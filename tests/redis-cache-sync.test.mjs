import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { CatalogCache } from '../server/cache.mjs';
import { createSource } from '../server/data.mjs';

class MemoryRedis {
  hashes = new Map();
  async ping() {}
  async expire() {}
  async hgetall(key) { return this.hashes.get(key) || {}; }
  async hset(key, fields) { this.hashes.set(key, fields); }
  async rename(from, to) { this.hashes.set(to, this.hashes.get(from)); this.hashes.delete(from); }
  async scan() { return ['0', [...this.hashes.keys()].filter(key => key.startsWith('test:reviews:'))]; }
  async eval(_script, _count, key, id) {
    const hash = await this.hgetall(key);
    return [Number(Boolean(hash.__meta)), hash[id] ?? null];
  }
}


test('PostgreSQL and Redis reconcile published snapshots by hash, including old edits and deletions', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const read = path => readFile(new URL(path, import.meta.url), 'utf8');
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    GRANT USAGE ON SCHEMA auth,public TO anon,authenticated;`);
  for (const file of ['supabase_schema.sql', 'supabase/migrations/20260926_community_v2.sql',
    'scripts/timetable/schema.sql', 'supabase/migrations/20261205_cache_snapshot_hash.sql']) {
    await db.exec(await read(`../${file}`));
  }
  const term = '00000000-0000-0000-0000-000000000001';
  await db.exec(`
    INSERT INTO colleges (name) VALUES ('学院');
    INSERT INTO courses (name) VALUES ('数学');
    INSERT INTO terms (id, year_term, is_current) VALUES ('${term}', '2026-1', true);
    INSERT INTO teachers (id, name, college_id, created_at)
      SELECT 't', '教师', id, '2024-01-01' FROM colleges;
    INSERT INTO course_offerings (teacher_id, course_id, term_id)
      SELECT 't', id, '${term}' FROM courses;
    INSERT INTO reviews (id, teacher_id, course_id, year_term, status, created_at, rating_version, user_id)
      SELECT 'r', 't', id, '2026-1', 'approved', '2024-02-01 00:00+00'::timestamptz, 2, 'private-user' FROM courses
      UNION ALL SELECT 'pending', 't', id, '2026-1', 'pending', '2024-02-02 00:00+00'::timestamptz, 2, 'other-user' FROM courses;
    INSERT INTO timetable_course_keys (source_key, course_code, source_department, course_id)
      SELECT 'k', 'c', '学院', id FROM courses;
    INSERT INTO timetable_sections (term_id, selection_code, course_key, credits, nature, campus,
      preferred, enrolled, capacity, source_row, source_hash)
      VALUES ('${term}', 'choice', 'k', 2.5, '必修', '西部校区', '', 0, 30, '{}', 'hash');
  `);
  const calls = [];
  let modifyAfterDelta = false;
  const rpc = async (name, params) => {
    assert.equal(name, 'swjtu_cache_snapshot');
    const { p_kind: kind, p_id: id, p_include_rows: includeRows, p_shards: shards } = params;
    calls.push({ kind, includeRows, shards });
    await db.exec('SET ROLE anon');
    let result;
    try {
      result = await db.query('SELECT public.swjtu_cache_snapshot($1,$2,$3,$4) AS data', [kind, id, includeRows, shards]);
    } finally {
      await db.exec('RESET ROLE');
    }
    if (modifyAfterDelta && kind === 'teachers' && includeRows && shards) {
      modifyAfterDelta = false;
      await db.exec("UPDATE teachers SET title = '最终职称' WHERE id = 't'");
    }
    return { data: result.rows[0].data, error: null };
  };
  const redis = new MemoryRedis();
  const source = createSource({ rpc });
  const cache = new CatalogCache(redis, source, { prefix: 'test:', logger: { warn() {}, info() {} } });
  await cache.publish(cache.reviewKey('t'), []);
  await cache.synchronize();
  assert.deepEqual((await cache.teacher('t')).row.course_offerings[0].terms, {
    id: term, year_term: '2026-1', is_current: true,
  });
  const sections = (await cache.timetable(term)).rows;
  assert.equal(sections[0].campus, '犀浦校区');
  assert.equal(sections[0].meetings[0].scheduleStatus, 'unknown');
  const loadedReviews = (await cache.reviews('t')).rows;
  assert.deepEqual(loadedReviews.map(row => row.id), ['r']);
  assert.equal(Object.hasOwn(loadedReviews[0], 'user_id'), false);

  calls.length = 0;
  await cache.synchronize();
  assert.equal(calls.length, 4);
  assert.ok(calls.every(call => !call.includeRows));

  calls.length = 0;
  await db.exec("UPDATE reviews SET likes = 5 WHERE id = 'r'");
  await cache.synchronize();
  assert.equal((await cache.reviews('t')).rows[0].likes, 5);
  const delta = calls.filter(call => call.includeRows);
  assert.equal(delta.length, 1);
  assert.equal(delta[0].kind, 'reviews');
  assert.match(delta[0].shards[0], /^2024-02:/);

  calls.length = 0;
  await db.exec("UPDATE teachers SET title = '变更职称' WHERE id = 't'; DELETE FROM reviews WHERE id = 'r'");
  modifyAfterDelta = true;
  await cache.synchronize();
  assert.equal((await cache.teacher('t')).row.title, '最终职称');
  assert.deepEqual((await cache.reviews('t')).rows, []);
  assert.deepEqual(calls.filter(call => call.kind === 'teachers').map(call =>
    call.includeRows ? (call.shards ? 'delta' : 'full') : 'manifest'), ['manifest', 'delta', 'manifest', 'full']);
});
