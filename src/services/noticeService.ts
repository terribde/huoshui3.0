import { cacheApiEnabled, cacheQuery, cacheRequest } from '../lib/cacheApi';
import { supabase } from '../lib/supabase';
import type { DataPage, Notice, NoticeQuery, NoticeSource } from '../types';

type NoticeRow = { id: number; url: string | null; category: Notice['category']; title: string; published_on: string };
type ApiNoticeRow = NoticeRow & { source_name: string };
type DatabaseNoticeRow = NoticeRow & { notice_sources: { name: string } };

const toNotice = (row: NoticeRow, sourceName: string): Notice => ({
  id: row.id, title: row.title, publishedOn: row.published_on, sourceName, category: row.category,
  url: row.url && /^https?:\/\/(?:[a-z0-9-]+\.)*swjtu\.edu\.cn\/[^\s\\]+$/.test(row.url) ? row.url : null,
});

// ilike 中的 % _ \ 按普通字符处理
const escapeLike = (text: string) => text.replace(/[\\%_]/g, char => `\\${char}`);

export const noticeService = {
  async getSources(signal: AbortSignal): Promise<DataPage<NoticeSource>> {
    if (cacheApiEnabled) {
      const items = await cacheRequest<NoticeSource[]>('/notices/sources', { signal });
      return { items, total: items.length };
    }
    if (!supabase) throw new Error('数据服务未配置');
    const { data, error } = await supabase.from('notice_sources').select('code,name').order('name').abortSignal(signal);
    if (error) throw new Error(error.message);
    return { items: data, total: data.length };
  },

  async getNoticesPage(options: NoticeQuery = {}, signal?: AbortSignal): Promise<DataPage<Notice>> {
    const page = options.page ?? 0;
    const pageSize = options.pageSize ?? 20;
    const source = options.source ?? 'all';
    const category = options.category ?? 'all';
    const text = (options.query ?? '').trim();

    // 启用缓存 API 的部署走 Node 接口（带 60 秒缓存）；否则直接读 Supabase（表对所有人只读开放）。
    if (cacheApiEnabled) {
      const data = await cacheRequest<DataPage<ApiNoticeRow>>(
        `/notices?${cacheQuery({ page, pageSize, source, category, query: text || undefined })}`, { signal });
      if (data.items.some(row => !('category' in row))) {
        throw new Error('通知服务正在更新，请稍后重试');
      }
      return { items: data.items.map(row => toNotice(row, row.source_name)), total: data.total };
    }
    if (!supabase) throw new Error('数据服务未配置');
    let request = supabase.from('campus_notices').select('id,url:original_url,category,title,published_on,notice_sources(name)', { count: 'exact' });
    if (source !== 'all') request = request.eq('source_code', source);
    if (category !== 'all') request = request.eq('category', category);
    if (text) request = request.ilike('title', `%${escapeLike(text)}%`);
    const from = page * pageSize;
    const paged = request
      .order('published_on', { ascending: false }).order('id', { ascending: false })
      .range(from, from + pageSize - 1);
    const { data, error, count } = await (signal ? paged.abortSignal(signal) : paged)
      .overrideTypes<DatabaseNoticeRow[], { merge: false }>();
    if (error) {
      if (error.code === 'PGRST103') return { items: [], total: 0 }; // 页码超出范围
      throw new Error(error.message);
    }
    return { items: data.map(row => toNotice(row, row.notice_sources.name)), total: count ?? 0 };
  },
};
