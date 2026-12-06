import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import express from 'express';
import { schema, validateAnswers, createSurveyStore, mountSurvey } from '../survey/store.mjs';
const valid = () => Object.fromEntries(schema.questions.filter(q => q.id !== 20).map(q => [q.id, q.type === 'text' ? { text: '' } : { selected: ['A'] }]));
test('required, exclusive, conditional and other validation', () => {
 const a = valid(); assert.equal(Object.keys(validateAnswers(a)).length, 26);
 delete a[1]; assert.throws(() => validateAnswers(a)); a[1] = { selected: ['B'] };
 a[4] = { selected: ['D', 'E'] }; assert.throws(() => validateAnswers(a)); a[4] = { selected: ['A','B'] };
 a[19] = { selected: ['C'] }; assert.throws(() => validateAnswers(a)); a[20] = { selected: ['A'] }; assert.ok(validateAnswers(a)[20]);
 a[19] = { selected: ['D'] }; assert.equal(validateAnswers(a)[20], undefined);
 a[2] = { selected: ['G'] }; assert.throws(() => validateAnswers(a)); a[2].other = '测试专业'; assert.equal(validateAnswers(a)[2].other, '测试专业');
 a[3] = { selected: ['Z'] }; assert.throws(() => validateAnswers(a));
});
test('HTTP persistence, retry idempotency and restart', async () => {
 const dir = mkdtempSync(join(tmpdir(), 'survey-test-')); const filename = join(dir, 'survey.sqlite');
 let store = createSurveyStore(DatabaseSync, filename); const app = express(); app.use(express.json()); mountSurvey(app, store);
 const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
 try {
  const payload = { id: '12345678-1234-4234-8234-123456789abc', version: 1, answers: valid() };
  const submit = body => fetch(`http://127.0.0.1:${server.address().port}/api/survey/responses`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await submit({...payload, answers: {}})).status, 400);
  assert.equal((await submit(payload)).status, 201); assert.equal((await submit(payload)).status, 201);
  store.close(); store = createSurveyStore(DatabaseSync, filename);
  const db = new DatabaseSync(filename); assert.equal(db.prepare('SELECT count(*) AS n FROM responses').get().n, 1); db.close();
  assert.throws(() => store.save(payload.id, { changed: true }), /已使用/);
 } finally { await new Promise(resolve => server.close(resolve)); store.close(); rmSync(dir, { recursive: true }); }
});

test('CSV supports Chinese, quoting, skipped conditions and formula protection', async () => {
 const { toCSV } = await import('../survey/export.mjs');
 const answers = validateAnswers(valid()); answers[27] = { text: '=1+1,"中文"\n换行' };
 const csv = toCSV([{ id: 'test', version: 1, submitted_at: '2026-11-06T00:00:00Z', answers: JSON.stringify(answers) }]);
 assert.ok(csv.startsWith('\uFEFF')); assert.ok(csv.includes('Q20_A')); assert.ok(csv.includes(String.fromCharCode(39) + "=1+1,"));
});
