import fs from 'node:fs';
import path from 'node:path';
export const schema = JSON.parse(fs.readFileSync(new URL('./schema.json', import.meta.url), 'utf8'));
export function validateAnswers(answers) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) throw new Error('答卷格式不正确');
  const clean = {};
  for (const q of schema.questions) {
    if (q.id === 20 && !answers[19]?.selected?.includes('C')) continue;
    const a = answers[q.id];
    if (q.type === 'text') {
      if (a?.text != null && typeof a.text !== 'string') throw new Error('开放题格式不正确');
      const text = (a?.text || '').trim();
      if (text.length > 2000) throw new Error('第 27 题最多填写 2000 字');
      clean[q.id] = { text }; continue;
    }
    const selected = a?.selected;
    if (!Array.isArray(selected) || !selected.length || new Set(selected).size !== selected.length || selected.some(x => !q.options.some(o => o.id === x)) || (q.type === 'single' && selected.length !== 1) || (selected.length > 1 && selected.some(x => q.exclusive.includes(x)))) throw new Error(`请检查第 ${q.id} 题的选项`);
    const other = q.options.some(o => o.other && selected.includes(o.id));
    if (other && (typeof a.other !== 'string' || !a.other.trim() || a.other.trim().length > 500)) throw new Error(`请填写第 ${q.id} 题的补充内容（最多 500 字）`);
    clean[q.id] = { selected: [...selected].sort(), ...(other ? { other: a.other.trim() } : {}) };
  }
  return clean;
}
export function createSurveyStore(DatabaseSync, filename) {
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS responses (id TEXT PRIMARY KEY, version INTEGER NOT NULL, submitted_at TEXT NOT NULL, answers TEXT NOT NULL)');
  const insert = db.prepare('INSERT OR IGNORE INTO responses VALUES (?, ?, ?, ?)');
  const find = db.prepare('SELECT answers FROM responses WHERE id = ?');
  return {
    save(id, answers) {
      const json = JSON.stringify(answers);
      const result = insert.run(id, schema.version, new Date().toISOString(), json);
      if (!result.changes && find.get(id).answers !== json) throw Object.assign(new Error('此提交编号已使用，请刷新页面后重试'), { status: 409 });
    },
    close() { db.close(); },
  };
}
export function mountSurvey(app, store) {
  app.post('/api/survey/responses', (req, res, next) => {
    if (!store) return res.status(503).json({ error: '问卷暂未开放，请稍后重试' });
    try {
      const { id, version, answers } = req.body;
      if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) || version !== schema.version) return res.status(400).json({ error: '问卷版本或提交编号无效，请刷新重试' });
      let clean;
      try { clean = validateAnswers(answers); } catch (error) { return res.status(400).json({ error: error.message }); }
      store.save(id, clean);
      res.status(201).json({ ok: true });
    } catch (error) { next(error); }
  });
}
