import React, { useState } from 'react';
import { ExternalLink, Search } from 'lucide-react';
import { usePagedQuery } from '../hooks/usePagedQuery';
import { noticeService } from '../services/noticeService';
import { Pagination, PageFeedback } from './Pagination';
import type { Notice } from '../types';

const PAGE_SIZE = 10;

export const NoticesPanel: React.FC = () => {
  const [source, setSource] = useState('all');
  const [keyword, setKeyword] = useState('');
  const sources = usePagedQuery('notice-sources', (_page, signal) => noticeService.getSources(signal), true, 0, 300_000);
  const notices = usePagedQuery<Notice>(
    JSON.stringify(['notices', source, keyword.trim()]),
    (page, signal) => noticeService.getNoticesPage({ source, query: keyword, page, pageSize: PAGE_SIZE }, signal),
    true, 0, 60_000,
  );

  return (
    <div className="space-y-3">
      <div className="p-3 bg-emerald-50 rounded-2xl border border-emerald-200 text-xs text-emerald-800">
        来源：SWJTU 新闻归档。点击通知查看归档原文。
      </div>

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

      <label className="flex items-center gap-2 text-xs text-gray-700">
        <span className="shrink-0 font-semibold">按学院筛选</span>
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
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="block p-3.5 bg-gray-50/80 hover:bg-gray-100/80 rounded-2xl border border-gray-100 space-y-1.5 transition-colors"
            >
              <span className="flex items-start justify-between gap-2">
                <span className="font-bold text-xs sm:text-sm text-gray-800 leading-snug">{item.title}</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0 mt-0.5 text-gray-400" aria-hidden="true" />
              </span>
              <span className="flex flex-wrap items-center gap-1.5 text-3xs text-gray-400">
                <time dateTime={item.publishedOn}>{item.publishedOn.replace(/-/g, '/')}</time>
                <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 font-semibold">
                  {item.sourceName}
                </span>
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
