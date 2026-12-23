import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../app.mjs';
import { noticeOptions, noticePage, noticeSources, createNoticeReader } from '../notices.mjs';

// 记录链式调用的假 Supabase 客户端。
function fakeClient(result) {
  const calls = [];
  const query = {
    select: (...args) => { calls.push(['select', ...args]); return query; },
    eq: (...args) => { calls.push(['eq', ...args]); return query; },
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
    ilike: (...args) => { calls.push(['ilike', ...args]); return query; },
    order: (...args) => { calls.push(['order', ...args]); return query; },
    range: (...args) => { calls.push(['range', ...args]); return Promise.resolve(result); },
  };
  return { calls, from: table => { calls.push(['from', table]); return query; } };
}
const row = { id: 1, url: 'https://news.swjtu.zip/article/1', title: 'T', published_on: '2026-09-30',
  original_url: 'https://scai.swjtu.edu.cn/info/1.htm', category: '考试',
  notice_sources: { name: '计算机与人工智能学院' }, content: 'secret', content_fetched_at: 'x' };

test('options validate source, query length and pagination', () => {
  assert.deepEqual(noticeOptions({}), { page: 0, pageSize: 20, query: '', source: 'all', category: 'all' });
  assert.throws(() => noticeOptions({ category: '其他' }), /category/);
  assert.throws(() => noticeOptions({ category: ['考试'] }), /category/);
  assert.equal(noticeOptions({ source: 'scai', query: ' 竞赛 ' }).query, '竞赛');
  assert.throws(() => noticeOptions({ source: 'scai,other' }), /source/);
  assert.throws(() => noticeOptions({ source: ['scai', 'civil'] }), /source/);
  assert.throws(() => noticeOptions({ query: 'x'.repeat(101) }), /filter/);
  assert.throws(() => noticeOptions({ pageSize: '0' }), /page size/i);
  assert.throws(() => noticeOptions({ page: '-1' }), /pagination/i);
});

test('page query filters, orders newest first and hides non-public columns', async () => {
  const client = fakeClient({ data: [row], count: 41, error: null });
  const result = await noticePage(client, { page: 2, pageSize: 10, query: '50%_a\\b', source: 'scai' });
  assert.deepEqual(result, { items: [{ id: 1, url: row.original_url, category: '考试', title: 'T', published_on: '2026-09-30', source_name: '计算机与人工智能学院' }], total: 41 });
  const names = client.calls.map(c => c[0]);
  assert.deepEqual(names, ['from', 'select', 'eq', 'ilike', 'order', 'order', 'range']);
  assert.deepEqual(client.calls[0], ['from', 'campus_notices']);
  assert.deepEqual(client.calls[2], ['eq', 'source_code', 'scai']);
  assert.deepEqual(client.calls[3], ['ilike', 'title', '%50\\%\\_a\\\\b%']);
  assert.deepEqual(client.calls[4], ['order', 'published_on', { ascending: false }]);
  assert.deepEqual(client.calls[6], ['range', 20, 29]);
  assert.ok(!client.calls[1][1].includes('content'));
});

test('all sources adds no filter and an expired page returns an empty result', async () => {
  const ok = fakeClient({ data: [], count: 0, error: null });
  await noticePage(ok, { page: 0, pageSize: 20, query: '', source: 'all' });
  assert.deepEqual(ok.calls.map(c => c[0]), ['from', 'select', 'order', 'order', 'range']);
  assert.deepEqual(await noticePage(fakeClient({ data: null, count: null, error: { code: 'PGRST103', message: 'range' } }),
    { page: 9, pageSize: 20, query: '', source: 'all' }), { items: [], total: 0 });
  await assert.rejects(noticePage(fakeClient({ data: null, count: null, error: { message: 'down' } }),
    { page: 0, pageSize: 20, query: '', source: 'all' }), error => error.status === undefined);
  await assert.rejects(noticePage(fakeClient({ data: [row], count: null, error: null }),
    { page: 0, pageSize: 20, query: '', source: 'all' }), /Incomplete/);
});

test('category and source filters compose and never fall back to the archive', async () => {
  const client = fakeClient({ data: [{ ...row, original_url: null, category: null }], count: 1, error: null });
  const data = await noticePage(client, noticeOptions({ source: 'scai', category: '考试', query: '期末' }));
  assert.deepEqual(client.calls.slice(2, 5), [
    ['eq', 'source_code', 'scai'], ['eq', 'category', '考试'], ['ilike', 'title', '%期末%'],
  ]);
  assert.equal(data.items[0].url, null);
  assert.equal(data.items[0].category, null);
});

test('reader caches identical queries for the ttl and evicts old entries', async () => {
  let clock = 0;
  const client = fakeClient({ data: [row], count: 1, error: null });
  const read = createNoticeReader(client, { ttlMs: 1000, maxEntries: 2, now: () => clock });
  const a = { page: 0, pageSize: 20, query: '', source: 'all' };
  assert.equal((await read(a)).cache, 'MISS');
  assert.equal((await read(a)).cache, 'HIT');
  clock = 1001;
  assert.equal((await read(a)).cache, 'MISS');
  await read({ ...a, query: 'b' }); await read({ ...a, query: 'c' });
  assert.equal((await read(a)).cache, 'MISS');
});

test('GET /api/notices responds through the app and rejects bad input', async t => {
  const client = fakeClient({ data: [row], count: 1, error: null });
  const cache = { available: true, lastSync: 1 };
  const server = createApp({ cache, authClient: client, userClient: () => client }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(`${base}/api/notices?source=scai&pageSize=5`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-cache'), 'MISS');
  const body = await response.json();
  assert.equal(body.data.total, 1);
  assert.equal(body.data.items[0].title, 'T');
  assert.equal(body.data.items[0].url, row.original_url);
  assert.equal(body.data.items[0].category, '考试');
  const byCategory = category => fetch(`${base}/api/notices?source=scai&pageSize=5&category=${encodeURIComponent(category)}`);
  assert.equal((await byCategory('考试')).headers.get('x-cache'), 'MISS');
  assert.equal((await byCategory('考研')).headers.get('x-cache'), 'MISS');
  assert.equal((await byCategory('考试')).headers.get('x-cache'), 'HIT');
  assert.equal((await byCategory('未指定')).status, 400);
  assert.equal(body.data.items[0].source_name, '计算机与人工智能学院');
  assert.equal((await fetch(`${base}/api/notices?source=scai%2Cother`)).status, 400);
  assert.equal((await fetch(`${base}/api/notices?pageSize=1000`)).status, 400);
  assert.equal((await fetch(`${base}/api/notices?source=scai&pageSize=5`)).headers.get('x-cache'), 'HIT');
});

test('source directory selects only public labels and stable filter codes', async () => {
  const rows = [{ code: 'scai', name: '计算机与人工智能学院' }];
  const client = fakeClient({ data: rows, error: null });
  assert.deepEqual(await noticeSources(client), rows);
  assert.deepEqual(client.calls, [
    ['from', 'notice_sources'], ['select', 'code,name'], ['order', 'name'],
  ]);
});
