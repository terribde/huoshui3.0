import { useEffect, useRef, useState } from 'react';
import schema from '../../server/survey/schema.json';
import './survey.css';
type Answer = { selected?: string[]; other?: string; text?: string };
export default function Survey() {
  const [answers, setAnswers] = useState<Record<number, Answer>>({});
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const id = useRef(crypto.randomUUID());
  const lock = useRef(false);
  useEffect(() => { document.title = '大学生发展与价值选择调查'; }, []);
  const visible = schema.questions.filter(q => q.id !== 20 || answers[19]?.selected?.includes('C'));
  const current = visible.filter(q => q.section === step);
  function errorFor(q: typeof schema.questions[number]) {
    const a = answers[q.id];
    if (q.type === 'text') return '';
    if (!a?.selected?.length) return '请选择至少一项';
    if (q.options.some(o => o.other && a.selected.includes(o.id)) && !a.other?.trim()) return '请补充填写“其他”内容';
    return '';
  }
  function update(n: number, value: Answer) {
    setAnswers(old => {
      const next = { ...old, [n]: value };
      if (n === 19 && !value.selected?.includes('C')) delete next[20];
      return next;
    });
    setErrors(old => ({ ...old, [n]: '' })); setMessage('');
  }
  function select(q: typeof schema.questions[number], option: string) {
    const a = answers[q.id] || {};
    let selected = a.selected || [];
    if (q.type === 'single') selected = [option];
    else if (selected.includes(option)) selected = selected.filter(x => x !== option);
    else if (q.exclusive.includes(option)) selected = [option];
    else selected = [...selected.filter(x => !q.exclusive.includes(x)), option];
    update(q.id, { selected, other: q.options.some(o => o.other && selected.includes(o.id)) ? a.other : '' });
  }
  function navigate(n: number) { setStep(n); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  async function advance() {
    if (lock.current) return;
    const found = Object.fromEntries((step === 5 ? visible : current).map(q => [q.id, errorFor(q)]).filter(([, error]) => error));
    setErrors(found);
    if (Object.keys(found).length) {
      const first = schema.questions.find(q => found[q.id])!;
      setStep(first.section);
      setTimeout(() => document.getElementById(`question-${first.id}`)?.focus(), 0); return;
    }
    if (step < 5) { navigate(step + 1); return; }
    lock.current = true; setBusy(true); setMessage('');
    try {
      const res = await fetch('/api/survey/responses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: id.current, version: schema.version, answers }), signal: AbortSignal.timeout(20000) });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.ok) throw new Error(result.error || '提交失败，请稍后重试');
      setDone(true); window.scrollTo(0, 0);
    } catch (e) { setMessage(e instanceof Error && e.name !== 'TimeoutError' && e.name !== 'TypeError' ? e.message : '网络连接暂时失败，你的答案仍保留在当前页面，请重试。'); }
    finally { lock.current = false; setBusy(false); }
  }
  const completed = visible.filter(q => q.type !== 'text' && !errorFor(q)).length;
  const required = visible.filter(q => q.type !== 'text').length;
  return <main className="survey-page"><div className="survey-wrap">
    <header className="survey-header"><span className="survey-eyebrow">CAMPUS LIFE · 大学生发展调研</span><h1>学历竞争背景下低年级大学生的<br className="survey-break" />发展焦虑与价值选择调查问卷</h1><p></p><div className="survey-tags"><span>匿名填写</span><span>大一 / 大二本科生</span><span>约 6—8 分钟</span></div></header>
    {done ? <section className="survey-success" role="status"><span className="survey-check">✓</span><h2>感谢你的认真填写！</h2><p>你的答卷已成功保存。谢谢你分享自己的想法与经历。</p><p>现在可以关闭此页面。</p></section> : <>
    <section className="survey-intro"><h2>在开始之前</h2><p>本调查面向大一、大二本科生，了解大家对专业前景、竞争压力、课外活动和个人发展的真实看法。问卷匿名，不涉及成绩评定；没有标准答案，请根据实际情况作答。</p><p>单选题只选择一项；多选题不限制数量（特殊互斥选项除外）；“其他”可自行填写。如选择“摆烂”，请填写其后的附加题。第 27 题选答，其余适用题必答。</p><p className="survey-muted">答案在当前页面保留，关闭或刷新页面后需重新填写。开放内容请勿填写姓名、学号等身份信息。</p></section>
    <div className="survey-progress"><div><strong>第 {step + 1} / 6 部分</strong><span>已完成 {completed} / {required} 道必答题</span></div><progress value={completed} max={required} aria-label="问卷完成进度" /></div>
    <form onSubmit={e => { e.preventDefault(); void advance(); }}>
    <h2 className="survey-section">{schema.sections[step]}</h2>
    <div className="survey-questions">{current.map(q => <section role="group" aria-labelledby={`title-${q.id}`} key={q.id} id={`question-${q.id}`} tabIndex={-1} className={errors[q.id] ? 'survey-question has-error' : 'survey-question'} aria-describedby={`hint-${q.id} error-${q.id}`}>
      <h3 id={`title-${q.id}`} className="survey-question-title"><span className="survey-number">{String(q.id).padStart(2, '0')}</span>{q.title}<span className="survey-kind">{q.type === 'multi' ? '多选' : q.type === 'single' ? '单选' : '选答'}</span></h3>
      <p className="survey-hint" id={`hint-${q.id}`}>{q.hint}</p>
      {q.type === 'text' ? <><textarea aria-label={q.title} maxLength={2000} rows={5} placeholder="愿意的话，写下你的经历或想法……" value={answers[q.id]?.text || ''} onChange={e => update(q.id, { text: e.target.value })} /><div className="survey-count">{answers[q.id]?.text?.length || 0} / 2000</div></> : <div className="survey-options">{q.options.map(o => <div key={o.id}><label className={answers[q.id]?.selected?.includes(o.id) ? 'survey-option selected' : 'survey-option'}><input type={q.type === 'single' ? 'radio' : 'checkbox'} name={`q${q.id}`} checked={answers[q.id]?.selected?.includes(o.id) || false} onChange={() => select(q, o.id)} /><span><b>{o.id}.</b> {o.label}</span></label>{o.other && answers[q.id]?.selected?.includes(o.id) && <input className="survey-other" aria-label={`第 ${q.id} 题补充内容`} placeholder="请补充说明（最多 500 字）" maxLength={500} value={answers[q.id]?.other || ''} onChange={e => update(q.id, { ...answers[q.id], other: e.target.value })} />}</div>)}</div>}
      <p className="survey-error" id={`error-${q.id}`} role={errors[q.id] ? 'alert' : undefined}>{errors[q.id]}</p>
    </section>)}</div>
    {message && <p role="alert" className="survey-submit-error">{message}</p>}
    <div className="survey-actions"><button type="button" disabled={step === 0 || busy} onClick={() => navigate(step - 1)}>上一部分</button><span>{step + 1} / 6</span><button className="survey-primary" disabled={busy} type="submit">{busy ? '正在提交…' : step === 5 ? '提交问卷' : '下一部分 →'}</button></div>
    </form><footer className="survey-footer">按照自己的真实感受作答即可，没有标准答案。</footer></>}
  </div></main>;
}
