import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { repairBundle, reproduceChunkDamage } from '../scripts/timetable/repair-upload.mjs';
import { parseCSV } from '../scripts/timetable/parse.mjs';

import { dashboardBundle, uploadTable } from '../scripts/timetable/dashboard-bundle.mjs';

const table = `public.${uploadTable}`;

async function syntheticBundle() {
  const chunkBytes = 104857;
  const payload = {
    term: '测试学期',
    summary: { sourceRows: 8, meetings: 0 },
    teachers: [],
    courses: [{ name: '测试课程' }],
    classes: [],
    sections: [],
  };
  const slots = Array.from({ length: 16 }, (_, i) => {
    const kind = i < 8 ? 'classes' : 'sections';
    const marker = `__test_slot_${i}__`;
    // Exercise both a damaged JSON field name and a damaged field value.
    const keyDamage = kind === 'classes';
    const row = keyDamage ? { pad: marker, 字段: 'value' } : { pad: marker, name: '课程', teacher_key: 'test' };
    return { kind, row, marker, keyDamage, number: payload[kind].push(row) };
  });
  const draft = await dashboardBundle(payload);
  const unpadded = draft.files['01-upload.csv'];
  let addedBytes = 0;
  const report = [];
  for (const { kind, row, marker, keyDamage, number } of slots) {
    const start = unpadded.indexOf(marker);
    const firstChar = unpadded.indexOf(keyDamage ? '字段' : '课程', start + marker.length);
    const offset = Buffer.byteLength(unpadded.slice(0, firstChar)) + addedBytes - marker.length;
    // Place the first byte before the boundary and the other two after it.
    const pad = 'x'.repeat((chunkBytes - (offset + 1) % chunkBytes) % chunkBytes);
    addedBytes += pad.length - marker.length;
    row.pad = pad;
    const field = keyDamage ? '���段' : 'name';
    const reason = keyDamage ? '字段名损坏' : '字段值损坏';
    const observed = keyDamage ? 'value' : '���程';
    report.push(`| ${kind} | ${number} | ${field} | ${reason} | ${observed} |`);
  }
  const { files, manifest } = await dashboardBundle(payload);
  const bytes = Buffer.from(files['01-upload.csv']);
  const repair = repairBundle(bytes, manifest, report.join('\n'));
  assert.equal(repair.evidence.repairedClasses, 8);
  assert.equal(repair.evidence.repairedSections, 8);
  return { files, bytes, repair };
}

test('UTF-8 chunk damage: atomic guarded repair, full integrity, retries and future ASCII uploads', async () => {
  const { files, bytes, repair } = await syntheticBundle();
  const db = new PGlite();
  try {
    await db.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
    await db.exec(files['00-create-upload-table.sql']);
    // A sentinel represents business data; repair must never touch it.
    await db.exec("CREATE TABLE public.teachers(id text PRIMARY KEY,name text); INSERT INTO teachers VALUES('existing','现有教师');");
    await db.query(`COPY ${table}(record_type,record_no,payload_text) FROM '/dev/blob' WITH (FORMAT csv,HEADER true)`, [],
      { blob: new Blob([reproduceChunkDamage(bytes)]) });
    const check = async () => (await db.query(files['02-check-upload.sql'])).rows[0];
    const fingerprint = async () => (await db.query(`SELECT md5(string_agg(payload_text,'' ORDER BY record_type,record_no)) AS h FROM ${table}`)).rows[0].h;
    const getRow = async (kind, no) => (await db.query(`SELECT payload_text FROM ${table} WHERE record_type=$1 AND record_no=$2`, [kind, no])).rows[0].payload_text;
    const setRow = (kind, no, value) => db.query(`UPDATE ${table} SET payload_text=$3 WHERE record_type=$1 AND record_no=$2`, [kind, no, value]);
    const damagedRows = async () => (await db.query(`SELECT count(*)::int AS n FROM ${table} WHERE strpos(payload_text,chr(65533))>0`)).rows[0].n;
    assert.equal((await check()).upload_status, 'NOT_READY');
    assert.equal(await damagedRows(), 16);
    const { sql } = repair;
    assert.ok(Buffer.byteLength(sql) < 40 * 1024);
    assert.match(sql, /^[\x00-\x7f]*$/);

    // An unexpected concurrent edit must abort and undo preceding patches.
    const oldSection = await getRow('sections', 8);
    const unexpected = JSON.parse(oldSection); unexpected.name = 'unexpected';
    await setRow('sections', 8, JSON.stringify(unexpected));
    const beforeUnexpected = await fingerprint();
    await assert.rejects(db.exec(sql), /Unexpected upload data/);
    await db.exec('ROLLBACK');
    assert.equal(await fingerprint(), beforeUnexpected);
    await setRow('sections', 8, oldSection);

    // A different, unreported corruption must also prevent partial commits.
    const oldCourse = await getRow('courses', 1);
    const unexpectedCourse = JSON.parse(oldCourse); unexpectedCourse.name = 'wrong';
    await setRow('courses', 1, JSON.stringify(unexpectedCourse));
    const beforeOtherDamage = await fingerprint();
    await assert.rejects(db.exec(sql), /Full upload checksum still differs/);
    await db.exec('ROLLBACK');
    assert.equal(await fingerprint(), beforeOtherDamage);
    await setRow('courses', 1, oldCourse);

    const results = await db.exec(sql);
    assert.equal(results.flatMap(r => r.rows).find(r => r.upload_status === 'READY').repaired_fields, 16);
    assert.equal((await check()).upload_status, 'READY');
    assert.equal((await check()).json_content_identical, true);
    assert.equal(await damagedRows(), 0);
    const second = await db.exec(sql);
    assert.equal(second.flatMap(r => r.rows).find(r => r.upload_status === 'READY').repaired_fields, 0);
    assert.deepEqual((await db.query('SELECT * FROM teachers')).rows, [{ id: 'existing', name: '现有教师' }]);

    // New ASCII uploads retain every original JSON value even with the same
    // buggy chunk decoder. Chinese is decoded only by the JSON parser.
    const safe = files['01-upload-ascii.csv'];
    assert.match(safe, /^[\x00-\x7f]*$/);
    assert.equal(reproduceChunkDamage(Buffer.from(safe)), safe);
    const original = parseCSV(bytes.toString('utf8'));
    const safeRows = parseCSV(safe);
    assert.equal(safeRows.length, original.length);
    for (let i = 0; i < original.length; i++) {
      assert.equal(safeRows[i].record_no, original[i].record_no);
      assert.equal(safeRows[i].record_type, original[i].record_type);
      assert.deepEqual(JSON.parse(safeRows[i].payload_text), JSON.parse(original[i].payload_text));
    }
    await db.exec(`TRUNCATE TABLE ${table}`);
    await db.query(`COPY ${table}(record_type,record_no,payload_text) FROM '/dev/blob' WITH (FORMAT csv,HEADER true)`, [],
      { blob: new Blob([safe]) });
    assert.equal((await check()).upload_status, 'READY');
  } finally {
    await db.close();
  }
});
