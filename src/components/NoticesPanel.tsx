import React, { useState } from 'react';
import { ExternalLink, Search } from 'lucide-react';
import { usePagedQuery } from '../hooks/usePagedQuery';
import { noticeService } from '../services/noticeService';
import { Pagination, PageFeedback } from './Pagination';
import { noticeCategories, type Notice, type NoticeCategory } from '../types';

const categoryColors: Record<NoticeCategory, string> = {
  保研: 'bg-violet-50 text-violet-700',
  考研: 'bg-indigo-50 text-indigo-700',
  选课: 'bg-emerald-50 text-emerald-700',
  考试: 'bg-amber-50 text-amber-800',
  评优评先: 'bg-rose-50 text-rose-700',
  课外活动: 'bg-orange-50 text-orange-700',
  科研竞赛: 'bg-blue-50 text-blue-700',
  校园生活: 'bg-cyan-50 text-cyan-800',
  其它通知: 'bg-gray-100 text-gray-600',
};

const PAGE_SIZE = 10;

export const NoticesPanel: React.FC = () => {
  const [source, setSource] = useState('all');
  const [category, setCategory] = useState<NoticeCategory | 'all'>('all');
  const [keyword, setKeyword] = useState('');
  const sources = usePagedQuery('notice-sources', (_page, signal) => noticeService.getSources(signal), true, 0, 300_000);
  const notices = usePagedQuery<Notice>(
    JSON.stringify(['notices', source, category, keyword.trim()]),
    (page, signal) => noticeService.getNoticesPage({ source, category, query: keyword, page, pageSize: PAGE_SIZE }, signal),
    true, 0, 60_000,
  );

  return (
    <div className="space-y-3">
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-gray-400 absolute left-3" />
        <input
          type="search"
          maxLength={100}
          placeholder="搜索通知标题…"
          aria-label="搜索通知标题"
          value={keyword}
          onChange={event => setKeyword(event.target.value)}
          className="w-full pl-9 pr-3 py-2 bg-gray-50 rounded-xl text-xs border border-gray-200 focus:outline-hidden focus:border-emerald-500 focus:bg-white"
        />
      </div>

      <div role="group" aria-label="通知分类" className="flex gap-1.5 overflow-x-auto py-1 sm:grid sm:grid-cols-5">
        {(['all', ...noticeCategories] as const).map(value => (
          <button
            key={value}
            type="button"
            aria-pressed={category === value}
            onClick={() => setCategory(value)}
            className={`shrink-0 rounded-xl px-3 sm:px-1 py-2 text-xs font-semibold transition-colors ${
              category === value ? 'bg-emerald-600 text-white' : 'bg-gray-50 text-gray-600 hover:bg-emerald-50'
            }`}
          >
            {value === 'all' ? '全部' : value}
          </button>
        ))}
      </div>

      <label className="flex items-center gap-2 text-xs text-gray-700">
        <span className="shrink-0 font-semibold">发布单位</span>
        <select
          value={source}
          onChange={event => setSource(event.target.value)}
          className="min-h-10 min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-3"
        >
          <option value="all">全部学院及教务单位</option>
          {sources.items.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
        </select>
      </label>
      {sources.loading && !sources.items.length && <p role="status" className="text-xs text-gray-500">正在加载学院列表…</p>}
      {sources.error && (
        <p role="alert" className="text-xs text-rose-700">
          学院列表加载失败。
          <button type="button" className="ml-1 underline" onClick={sources.reload}>重试</button>
        </p>
      )}

      <PageFeedback loading={notices.loading && notices.items.length === 0} error={notices.error} onRetry={notices.reload} />

      {!notices.loading && !notices.error && notices.items.length === 0 && (
        <div className="py-10 text-center text-xs text-gray-400">没有找到相关通知</div>
      )}

      <ul className="space-y-2">
        {notices.items.map(item => (
          <li key={item.id}>
            <a
              href={item.url ?? undefined}
              aria-disabled={!item.url || undefined}
              target="_blank"
              rel="noopener noreferrer"
              className="block p-3.5 bg-gray-50/80 [&[href]]:hover:bg-gray-100/80 rounded-2xl border border-gray-100 space-y-1.5 transition-colors"
            >
              <span className="flex items-start justify-between gap-2">
                <span className="font-bold text-xs sm:text-sm text-gray-800 leading-snug">{item.title}</span>
                {item.url && <ExternalLink className="w-3.5 h-3.5 shrink-0 mt-0.5 text-gray-400" aria-hidden="true" />}
              </span>
              <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-500">
                {item.category && (
                  <span className={`rounded-md px-1.5 py-0.5 font-semibold ${categoryColors[item.category]}`}>
                    {item.category}
                  </span>
                )}
                <span>{item.sourceName}</span>
                <time dateTime={item.publishedOn}>{item.publishedOn.replace(/-/g, '/')}</time>
                {!item.url && <span>原文暂不可用</span>}
              </span>
            </a>
          </li>
        ))}
      </ul>

      <Pagination
        page={notices.page}
        total={notices.total}
        pageSize={PAGE_SIZE}
        loading={notices.loading}
        onPageChange={notices.setPage}
      />
    </div>
  );
};
