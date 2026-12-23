import { pagination } from './data.mjs';

const NOTICE_SELECT = 'id,original_url,category,title,published_on,notice_sources(name)';
const CATEGORIES = new Set(['保研', '考研', '选课', '考试', '评优评先', '课外活动', '科研竞赛', '校园生活', '其它通知']);

export function noticeOptions(query) {
  const options = { ...pagination(query), query: String(query.query ?? '').trim(),
    source: query.source ?? 'all', category: query.category ?? 'all' };
  if (options.category !== 'all' && !CATEGORIES.has(options.category)) throw new Error('Invalid notice category');
  if (options.query.length > 100) throw new Error('Invalid notice filter');
  if (typeof options.source !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(options.source)) {
    throw new Error('Invalid notice source');
  }
  return options;
}

// ilike 中 % _ \ 有特殊含义，用户输入按普通字符处理。
const escapeLike = text => text.replace(/[\\%_]/g, char => `\\${char}`);

function publicNotice(row) {
  return { id: row.id, url: row.original_url ?? null, category: row.category, title: row.title, published_on: row.published_on,
    source_name: row.notice_sources.name };
}

export async function noticeSources(client) {
  const { data, error } = await client.from('notice_sources').select('code,name').order('name');
  if (error) throw new Error(error.message);
  if (!Array.isArray(data)) throw new Error('Incomplete source directory response');
  return data;
}

export async function noticePage(client, { page, pageSize, query, source, category = 'all' }) {
  let request = client.from('campus_notices').select(NOTICE_SELECT, { count: 'exact' });
  if (source !== 'all') request = request.eq('source_code', source);
  if (category !== 'all') request = request.eq('category', category);
  if (query) request = request.ilike('title', `%${escapeLike(query)}%`);
  const from = page * pageSize;
  const { data, error, count } = await request
    .order('published_on', { ascending: false }).order('id', { ascending: false })
    .range(from, from + pageSize - 1);
  if (error) {
    // PostgREST 对超出总数的偏移返回 PGRST103；这是请求问题，不是服务故障。
    if (error.code === 'PGRST103') return { items: [], total: 0 };
    throw new Error(error.message);
  }
  if (!Array.isArray(data) || !Number.isSafeInteger(count)) throw new Error('Incomplete database response');
  return { items: data.map(publicNotice), total: count };
}

// 通知更新很慢，而接口是公开的：同一查询 60 秒内只访问一次数据库。
export function createNoticeReader(client, { ttlMs = 60000, maxEntries = 200, now = Date.now } = {}) {
  const entries = new Map();
  return async function readNotices(options) {
    const key = JSON.stringify([options.page, options.pageSize, options.query, options.source, options.category ?? 'all']);
    const hit = entries.get(key);
    if (hit && now() - hit.at < ttlMs) return { cache: 'HIT', data: hit.data };
    const data = await noticePage(client, options);
    entries.delete(key);
    entries.set(key, { at: now(), data });
    while (entries.size > maxEntries) entries.delete(entries.keys().next().value);
    return { cache: 'MISS', data };
  };
}
