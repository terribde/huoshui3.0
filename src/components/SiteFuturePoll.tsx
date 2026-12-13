import React, { useEffect, useState } from 'react';
import { getAnalyticsVisitorId } from '../lib/analytics';
import { cacheRequest } from '../lib/cacheApi';

const choices = [
  { id: 1, label: '保留历史数据，沿用「交大活水」这个名字。' },
  { id: 2, label: '保留历史数据，给网站换一个新名字。' },
  { id: 3, label: '移除从「交大活水」迁移的全部历史数据，继续运营网站。' },
  { id: 4, label: '移除从「交大活水」迁移的全部历史数据，关闭网站。' },
] as const;

type Choice = typeof choices[number]['id'];
type VoteResult = { choice: Choice; counts: Partial<Record<Choice, number>> };
type PollStatus = { choice: null } | VoteResult;

const pollPath = '/site-future-poll';

export function readSiteFuturePollStatus(signal = AbortSignal.timeout(10000)) {
  return cacheRequest<PollStatus>(`${pollPath}/status`, {
    method: 'POST', body: { visitorId: getAnalyticsVisitorId() }, signal,
  });
}

function VoteResults({ result }: { result: VoteResult }) {
  const total = choices.reduce((sum, { id }) => sum + (result.counts[id] ?? 0), 0);
  return (
    <div className="mt-3 space-y-3">
      <p role="status" className="text-sm text-slate-600">你已投票，共收到 {total} 票。</p>
      <ul className="space-y-3.5">
        {choices.map(({ id, label }) => {
          const votes = result.counts[id] ?? 0;
          const percent = total ? votes / total * 100 : 0;
          return (
            <li key={id}>
              <div className="flex items-start justify-between gap-3 text-sm">
                <span className="leading-relaxed text-slate-800">
                  {label}{result.choice === id && <strong className="block text-xs text-indigo-700">你的选择</strong>}
                </span>
                <span className="shrink-0 tabular-nums text-slate-600">{votes} 票 · {percent.toFixed(1)}%</span>
              </div>
              <div aria-hidden="true" className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-indigo-500" style={{ width: `${percent}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function SiteFuturePoll() {
  const [status, setStatus] = useState<PollStatus | null>(null);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [suggestedName, setSuggestedName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const data = await readSiteFuturePollStatus();
        if (active) setStatus(data);
      } catch {
        if (active) setError('暂时无法读取投票，请重试。');
      }
    }
    void load();
    return () => { active = false; };
  }, [loadAttempt]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!choice || submitting) return;

    const name = suggestedName.trim();
    if (choice === 2 && !name) {
      setError('请输入建议站名。');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const data = await cacheRequest<VoteResult>(pollPath, {
        method: 'POST', body: { visitorId: getAnalyticsVisitorId(), choice, ...(choice === 2 ? { suggestedName: name } : {}) },
        signal: AbortSignal.timeout(10000),
      });
      setStatus(data);
    } catch {
      setError('暂时无法确认投票结果，请再提交一次。');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-labelledby="site-future-poll-title" className="rounded-2xl border border-indigo-100 bg-indigo-50/50 p-4 sm:p-5">
      <h3 id="site-future-poll-title" className="text-base font-semibold text-slate-900">你希望这个网站以什么样的方式继续存在？</h3>
      {status && 'counts' in status ? <VoteResults result={status} /> : (
        <form onSubmit={submit} className="mt-3 space-y-3">
          <p id="site-future-poll-help" className="text-sm text-slate-600">同一浏览器限投一票，提交后无法修改。</p>
          <fieldset aria-labelledby="site-future-poll-title" aria-describedby="site-future-poll-help"
            disabled={submitting} className="space-y-2">
            {choices.map(({ id, label }) => (
              <div key={id} className={`rounded-xl border bg-white ${choice === id ? 'border-indigo-400' : 'border-slate-200'}`}>
                <label className="flex min-h-11 cursor-pointer items-start gap-2.5 px-3 py-2.5 text-sm leading-relaxed text-slate-800">
                  <input type="radio" name="site-future-choice" value={id} checked={choice === id}
                    onChange={() => setChoice(id)} className="mt-1 h-4 w-4 shrink-0 accent-indigo-600" />
                  {label}
                </label>
                {id === 2 && choice === id && (
                  <div className="px-3 pb-3 pl-9">
                    <label htmlFor="site-future-name" className="mb-1 block text-sm text-slate-700">你希望它叫什么名字？</label>
                    <input id="site-future-name" type="text" required maxLength={60} value={suggestedName}
                      onChange={event => setSuggestedName(event.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900" />
                  </div>
                )}
              </div>
            ))}
          </fieldset>
          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
          {status === null && error ? (
            <button type="button" onClick={() => { setError(''); setLoadAttempt(attempt => attempt + 1); }}
              className="min-h-11 rounded-xl border border-indigo-200 bg-white px-4 text-sm font-semibold text-indigo-700">重试</button>
          ) : (
            <button type="submit" disabled={status === null || choice === null || submitting}
              className="min-h-11 w-full rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-600">
              {submitting ? '正在提交…' : status === null ? '正在读取投票…' : '提交投票'}
            </button>
          )}
        </form>
      )}
    </section>
  );
}
