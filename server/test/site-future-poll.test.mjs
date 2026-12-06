import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createApp } from '../app.mjs';
import { createSiteFuturePollStore } from '../site-future-poll.mjs';

test('anonymous poll persists one vote per analytics visitor and reveals only aggregate results', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'site-future-poll-'));
  const filename = join(folder, 'survey.sqlite');
  const surveyDb = new DatabaseSync(filename);
  surveyDb.exec("CREATE TABLE responses(id TEXT PRIMARY KEY); INSERT INTO responses VALUES ('survey-response');");
  surveyDb.close();

  let store = createSiteFuturePollStore(DatabaseSync, filename);
  const server = createApp({ siteFuturePoll: store }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    store.close();
    unlinkSync(filename);
    rmdirSync(folder);
  });
  const first = 'a0000000-0000-0000-0000-000000000001';
  const second = 'b0000000-0000-0000-0000-000000000002';
  const request = (data, path = '') => fetch(`http://127.0.0.1:${server.address().port}/api/site-future-poll${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  const read = async visitorId => (await request({ visitorId }, '/status')).json();
  const vote = async (visitorId, choice, suggestedName) => (await request({ visitorId, choice, suggestedName })).json();

  assert.equal((await request({ choice: 1 })).status, 400);
  assert.equal((await request({ visitorId: first, choice: '2' })).status, 400);
  assert.equal((await request({ visitorId: first, choice: 2 })).status, 400);
  assert.equal((await request({ visitorId: first, choice: 2, suggestedName: '　 ' })).status, 400);
  assert.equal((await request({ visitorId: first, choice: 2, suggestedName: '字'.repeat(61) })).status, 400);
  assert.deepEqual(await read(first), { data: { choice: null } });

  const [one, retry] = await Promise.all([vote(first, 2, '  新站  '), vote(first.toUpperCase(), 2, '  新站  ')]);
  assert.deepEqual(one, { data: { choice: 2, counts: { 2: 1 } } });
  assert.deepEqual(retry, one);
  assert.deepEqual(await vote(first, 4), one);
  assert.deepEqual(await read(second), { data: { choice: null } });
  assert.deepEqual(await vote(second, 3, '忽略'), { data: { choice: 3, counts: { 2: 1, 3: 1 } } });
  assert.deepEqual(await read(first), { data: { choice: 2, counts: { 2: 1, 3: 1 } } });

  store.close();
  store = createSiteFuturePollStore(DatabaseSync, filename);
  assert.deepEqual(store.read(first), { choice: 2, counts: { 2: 1, 3: 1 } });
  const db = new DatabaseSync(filename);
  try {
    assert.deepEqual(db.prepare('SELECT suggested_name FROM site_future_votes ORDER BY visitor_id').all().map(row => row.suggested_name), ['新站', null]);
    assert.equal(db.prepare('SELECT id FROM responses').get().id, 'survey-response');
  } finally {
    db.close();
  }
});
