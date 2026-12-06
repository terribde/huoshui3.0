import { createHash, randomUUID } from 'node:crypto';

const READ_TEACHER = `
return {redis.call('HEXISTS', KEYS[1], '__meta'), redis.call('HGET', KEYS[1], ARGV[1])}`;

const PATCH = `
if redis.call('HEXISTS', KEYS[1], '__meta') == 1 then
  if ARGV[2] == '' then redis.call('HDEL', KEYS[1], ARGV[1])
  else redis.call('HSET', KEYS[1], ARGV[1], ARGV[2]) end
end
if redis.call('HEXISTS', KEYS[2], '__meta') == 1 then
  if ARGV[4] == '' then redis.call('HDEL', KEYS[2], ARGV[3])
  else redis.call('HSET', KEYS[2], ARGV[3], ARGV[4]) end
end
return 1`;

const sha256 = value => createHash('sha256').update(value).digest('hex');

function hashSnapshot(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.shard)) groups.set(row.shard, []);
    groups.get(row.shard).push(row);
  }
  const shards = Object.fromEntries([...groups].sort(([a], [b]) => a < b ? -1 : 1).map(([shard, entries]) => [
    shard,
    sha256(entries.sort((a, b) => Buffer.compare(Buffer.from(a.id), Buffer.from(b.id)))
      .map(({ id, payload }) => `${createHash('md5').update(id).digest('hex')}:${payload}`).join('\n')),
  ]));
  return { shards, hash: sha256(Object.entries(shards).map(([shard, hash]) => `${shard}:${hash}`).join('\n')) };
}

function readStoredRows(fields) {
  try {
    const metadata = JSON.parse(fields.__meta);
    if (metadata.hashVersion !== 1) return null;
    return Object.entries(fields).filter(([id]) => id !== '__meta').map(([id, payload]) => ({
      id, payload, shard: Object.hasOwn(metadata.shards, id) ? metadata.shards[id] : 'unassigned',
    }));
  } catch {
    return null;
  }
}

export class CatalogCache {
  constructor(redis, source, { prefix = 'swjtu:prod:cache:v1:', ttl = 604800, logger = console } = {}) {
    this.redis = redis;
    this.source = source;
    this.prefix = prefix;
    this.ttl = ttl;
    this.logger = logger;
    this.available = true;
    this.tail = Promise.resolve();
    this.flights = new Map();
    this.lastSync = 0;
  }
  get teacherKey() { return `${this.prefix}teachers`; }
  get termKey() { return `${this.prefix}terms`; }
  timetableKey(id) { return `${this.prefix}timetable:${id}`; }
  reviewKey(id) { return `${this.prefix}reviews:${id}`; }
  exclusive(operation) {
    const next = this.tail.then(operation, operation);
    this.tail = next.catch(() => {});
    return next;
  }
  failure(error) {
    if (this.available) this.logger.warn('[cache] bypass enabled:', error.message);
    this.available = false;
  }
  async snapshot(key) {
    if (!this.available) return null;
    try {
      const fields = await this.redis.hgetall(key);
      if (!fields.__meta) return null;
      return Object.entries(fields).filter(([id]) => id !== '__meta').map(([, value]) => JSON.parse(value));
    } catch (error) { this.failure(error); return null; }
  }
  async publish(key, rows, metadata = {}, storedRows) {
    if (key.startsWith(`${this.prefix}timetable:`)) {
      metadata = { schemaVersion: 1, termId: key.slice(`${this.prefix}timetable:`.length),
        sectionCount: rows.length,
        meetingCount: rows.reduce((count, section) => count + section.meetings.filter(meeting => meeting.id).length, 0),
        ...metadata };
    }
    const temporary = `${this.prefix}staging:${randomUUID()}`;
    const fields = Object.fromEntries(storedRows
      ? storedRows.map(({ id, payload }) => [id, payload])
      : rows.map(row => [row.id, JSON.stringify(row)]));
    const values = { ...fields, __meta: JSON.stringify({ refreshedAt: Date.now(), ...metadata }) };
    try {
      await this.redis.hset(temporary, values);
      await this.redis.expire(temporary, this.ttl);
      await this.redis.rename(temporary, key);
    } catch (error) {
      await this.redis.del(temporary).catch(() => {});
      throw error;
    }
  }
  async load(key, loader) {
    const cached = await this.snapshot(key);
    if (cached) return { rows: cached, cache: 'HIT' };
    if (!this.flights.has(key)) {
      const flight = this.exclusive(async () => {
        const existing = await this.snapshot(key);
        if (existing) return { rows: existing, cache: 'HIT' };
        const rows = await loader();
        if (this.available) {
          try { await this.publish(key, rows); }
          catch (error) { this.failure(error); }
        }
        return { rows, cache: this.available ? 'MISS' : 'BYPASS' };
      }).finally(() => this.flights.delete(key));
      this.flights.set(key, flight);
    }
    return this.flights.get(key);
  }
  teachers() { return this.load(this.teacherKey, () => this.source.teachers()); }
  async teacher(id) {
    if (this.available) {
      try {
        const [complete, value] = await this.redis.eval(READ_TEACHER, 1, this.teacherKey, id);
        if (complete) return { row: value === null ? null : JSON.parse(value), cache: 'HIT' };
      } catch (error) { this.failure(error); }
    }
    const { rows, cache } = await this.teachers();
    return { row: rows.find(row => row.id === id) || null, cache };
  }
  terms() { return this.load(this.termKey, () => this.source.terms()); }
  timetable(id) { return this.load(this.timetableKey(id), () => this.source.timetable(id)); }
  reviews(id) { return this.load(this.reviewKey(id), () => this.source.reviews(id)); }

  // The DB write and cache refresh share the queue with full snapshot refreshes.
  mutate(operation) { return this.exclusive(operation); }
  async changedReview(teacherId, reviewId, { teacherChanged = true } = {}) {
    try {
      const [teacher, review] = await Promise.all([
        teacherChanged ? this.source.teacher(teacherId) : Promise.resolve(undefined),
        this.source.review(reviewId),
      ]);
      if (!this.available) return;
      if (teacherChanged) {
        await this.redis.eval(PATCH, 2, this.teacherKey, this.reviewKey(teacherId),
          teacherId, teacher ? JSON.stringify(teacher) : '', reviewId, review ? JSON.stringify(review) : '');
      } else {
        await this.redis.eval(PATCH, 2, this.reviewKey(teacherId), this.reviewKey(teacherId),
          reviewId, review ? JSON.stringify(review) : '', reviewId, review ? JSON.stringify(review) : '');
      }
    } catch (error) {
      this.failure(error);
      await this.redis.del(this.teacherKey, this.reviewKey(teacherId)).catch(() => {});
    }
  }
  async refreshSnapshot(key, fetchSnapshot, loader, metadata, stats) {
    const publishVerified = async (storedRows, method) => {
      const rows = storedRows.map(({ payload }) => JSON.parse(payload));
      const shards = Object.fromEntries(storedRows.map(({ id, shard }) => [id, shard]));
      await this.publish(key, rows, { ...metadata, hashVersion: 1, shards }, storedRows);
      stats[method]++;
      return rows;
    };

    const database = await fetchSnapshot();
    if (database) {
      const stored = readStoredRows(await this.redis.hgetall(key));
      if (stored) {
        const local = hashSnapshot(stored);
        if (local.hash === database.hash) {
          await this.redis.expire(key, this.ttl);
          stats.matched++;
          return stored.map(({ payload }) => JSON.parse(payload));
        }
        const changed = new Set([...Object.keys(local.shards), ...Object.keys(database.shards)]
          .filter(shard => local.shards[shard] !== database.shards[shard]));
        const delta = await fetchSnapshot(true, [...changed]);
        if (delta) {
          const merged = [...stored.filter(({ shard }) => !changed.has(shard)), ...delta.rows];
          const verified = await fetchSnapshot();
          if (verified && hashSnapshot(merged).hash === verified.hash) return publishVerified(merged, 'patched');
        }
      }
      const full = await fetchSnapshot(true);
      if (full) {
        if (hashSnapshot(full.rows).hash !== full.hash) throw new Error('Full cache snapshot hash mismatch');
        return publishVerified(full.rows, 'rebuilt');
      }
    }
    const rows = await loader();
    await this.publish(key, rows, metadata);
    stats.legacy++;
    return rows;
  }
  synchronize() {
    if (this.syncFlight) return this.syncFlight;
    this.syncFlight = (async () => {
      try {
        await this.redis.ping();
        const stats = { matched: 0, patched: 0, rebuilt: 0, legacy: 0 };
        let hashSync = typeof this.source.cacheSnapshot === 'function';
        const refresh = (key, kind, id, loader, metadata = {}) => this.exclusive(() =>
          this.refreshSnapshot(key, async (includeRows, shards) => {
            if (!hashSync) return null;
            const result = await this.source.cacheSnapshot(kind, id, includeRows, shards);
            if (result === null) hashSync = false;
            return result;
          }, loader, metadata, stats));
        const teacherRows = await refresh(this.teacherKey, 'teachers', null, () => this.source.teachers());
        if (this.source.terms && this.source.timetable) {
          const termRows = await refresh(this.termKey, 'terms', null, () => this.source.terms());
          const current = termRows.filter(term => term.is_current);
          if (current.length > 1) throw new Error('Multiple current terms');
          for (const term of current) {
            await refresh(this.timetableKey(term.id), 'timetable', term.id, () => this.source.timetable(term.id), {
              termId: term.id, yearTerm: term.year_term, schemaVersion: 1,
            });
          }
        }
        const reviewKeys = [];
        let cursor = '0';
        do {
          const result = await this.redis.scan(cursor, 'MATCH', `${this.prefix}reviews:*`, 'COUNT', 100);
          cursor = result[0];
          reviewKeys.push(...result[1]);
        } while (cursor !== '0');
        for (const key of new Set(reviewKeys)) {
          const id = key.slice(`${this.prefix}reviews:`.length);
          // Let pending writes run between review groups during a long calibration.
          await refresh(key, 'reviews', id, () => this.source.reviews(id));
        }
        this.available = true;
        this.lastSync = Date.now();
        this.logger.info(`[cache] synchronized ${teacherRows.length} teachers, ${new Set(reviewKeys).size} review groups`, stats);
      } catch (error) { this.failure(error); throw error; }
    })().finally(() => { this.syncFlight = null; });
    return this.syncFlight;
  }
}
