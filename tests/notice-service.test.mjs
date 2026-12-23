import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/services/noticeService.ts', import.meta.url), 'utf8')
  .replace(/^import .*;\r?\n/gm, '').replace('export const noticeService', 'globalThis.service');
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const row = { id: 1, title: '缓考申请', category: '考试', published_on: '2026-12-10',
  url: 'https://bksy.swjtu.edu.cn/info/1.htm', source_name: '本科生院' };
const filter = { query: '缓考', category: '考试', source: 'bksy' };

test('cached notices send all filters, reject stale payloads and block archive links', async () => {
  const context = { cacheApiEnabled: true, cacheQuery: params => new URLSearchParams(params),
    cacheRequest: async path => {
      const params = new URL(path, 'https://example.org').searchParams;
      for (const [key, value] of Object.entries(filter)) assert.equal(params.get(key), value);
      return { items: [row, { ...row, url: 'https://news.swjtu.zip/article/1' }], total: 2 };
    } };
  vm.runInNewContext(js, context);
  const page = await context.service.getNoticesPage(filter);
  assert.equal(page.items[0].category, '考试');
  assert.equal(page.items[0].url, row.url);
  assert.equal(page.items[1].url, null);
  context.cacheRequest = async () => ({ items: [{ id: 1, url: 'https://news.swjtu.zip/article/1' }], total: 1 });
  await assert.rejects(context.service.getNoticesPage(filter), /正在更新/);
});

test('direct Supabase reads select the official address and filter before pagination', async () => {
  const calls = [];
  const query = {
    select(fields) { assert.ok(fields.includes('url:original_url,category')); return this; },
    eq(k, v) { calls.push([k, v]); return this; },
    ilike(k, v) { calls.push([k, v]); return this; },
    order() { return this; },
    range(a, b) { calls.push([a, b]); return this; },
    overrideTypes() { return { data: [{ ...row, notice_sources: { name: row.source_name } }], count: 1 }; },
  };
  const context = { cacheApiEnabled: false, supabase: { from: () => query } };
  vm.runInNewContext(js, context);
  const page = await context.service.getNoticesPage(filter);
  assert.deepEqual(calls, [['source_code', 'bksy'], ['category', '考试'], ['title', '%缓考%'], [0, 19]]);
  assert.equal(page.items[0].url, row.url);
  assert.equal(page.items[0].sourceName, row.source_name);
});
