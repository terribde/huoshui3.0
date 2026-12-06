import { DatabaseSync } from 'node:sqlite';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { schema } from './store.mjs';
export function toCSV(rows) {
  const columns = [ ['答卷编号', r => r.id], ['问卷版本', r => r.version], ['提交时间（UTC）', r => r.submitted_at] ];
  for (const q of schema.questions) {
    if (q.type === 'multi') for (const o of q.options) columns.push([`Q${q.id}_${o.id} ${o.label}`, r => r.a[q.id] ? Number(r.a[q.id].selected.includes(o.id)) : '']);
    else columns.push([`Q${q.id} ${q.title}`, r => q.type === 'text' ? r.a[q.id]?.text || '' : r.a[q.id]?.selected?.join(';') || '']);
    if (q.options.some(o => o.other)) columns.push([`Q${q.id}_其他`, r => r.a[q.id]?.other || '']);
  }
  const cell = v => { const text = String(v ?? ''); return '"' + (/^[\s]*[=+@\-]/.test(text) ? "'" + text : text).replaceAll('"', '""') + '"'; };
  return '\uFEFF' + [columns.map(c => cell(c[0])).join(','), ...rows.map(row => { const r = { ...row, a: JSON.parse(row.answers) }; return columns.map(c => cell(c[1](r))).join(','); })].join('\r\n') + '\r\n';
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
 const [database, output] = process.argv.slice(2);
 if (!database || !output) { console.error('用法：node server/survey/export.mjs <数据库路径> <输出.csv>'); process.exitCode = 1; }
 else {
  const db = new DatabaseSync(database, { readOnly: true });
  try { const rows = db.prepare('SELECT * FROM responses ORDER BY submitted_at, id').all(); writeFileSync(output, toCSV(rows), { flag: 'wx' }); console.log(`已导出 ${rows.length} 份答卷到 ${output}`); }
  finally { db.close(); }
 }
}
