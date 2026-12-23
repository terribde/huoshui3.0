-- Keep url as the stable archive identity for the collector. NULL category means pending.
ALTER TABLE public.campus_notices
  ADD COLUMN original_url text CHECK (
    original_url ~ '^https?://([a-z0-9-]+\.)*swjtu\.edu\.cn/[^[:space:]]+$'
  ),
  ADD COLUMN category text CHECK (
    category IN ('保研', '考研', '选课', '考试', '评优评先', '课外活动', '科研竞赛', '校园生活', '其它通知')
  );

CREATE INDEX campus_notices_category_published_idx
  ON public.campus_notices (category, published_on DESC, id DESC);

NOTIFY pgrst, 'reload schema';
