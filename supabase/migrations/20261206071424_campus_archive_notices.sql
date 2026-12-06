-- The archive feed has its own tables so it can be deployed alongside the
-- legacy notices collector without changing any existing tables or policies.
CREATE TABLE public.notice_sources (
  code TEXT PRIMARY KEY CHECK (code ~ '^[a-z0-9][a-z0-9_-]{0,63}$' AND code <> 'all'),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100)
);

CREATE TABLE public.campus_notices (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  url TEXT NOT NULL UNIQUE CHECK (url ~ '^https://news\.swjtu\.zip/article/[1-9][0-9]*$'),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 500),
  published_on DATE NOT NULL,
  source_code TEXT NOT NULL REFERENCES public.notice_sources (code),
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX campus_notices_published_idx ON public.campus_notices (published_on DESC, id DESC);
CREATE INDEX campus_notices_source_published_idx ON public.campus_notices (source_code, published_on DESC, id DESC);

-- Match the repository's crawler account convention. This helper is scoped to
-- the authenticated caller, outside the Data API schema.
CREATE FUNCTION private.swjtu_is_notice_crawler() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users a
    JOIN auth.users u ON lower(u.email) = lower(a.email)
    WHERE u.id = (SELECT auth.uid()) AND u.email_confirmed_at IS NOT NULL
      AND a.is_active AND a.role = 'crawler'
  )
$$;
REVOKE ALL ON FUNCTION private.swjtu_is_notice_crawler() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.swjtu_is_notice_crawler() TO authenticated;

ALTER TABLE public.notice_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campus_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notice_sources, public.campus_notices FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.notice_sources, public.campus_notices TO anon, authenticated;
GRANT INSERT, UPDATE ON public.notice_sources, public.campus_notices TO authenticated;

CREATE POLICY notice_sources_public_read ON public.notice_sources
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY notice_sources_crawler_insert ON public.notice_sources
  FOR INSERT TO authenticated WITH CHECK ((SELECT private.swjtu_is_notice_crawler()));
CREATE POLICY notice_sources_crawler_update ON public.notice_sources
  FOR UPDATE TO authenticated USING ((SELECT private.swjtu_is_notice_crawler()))
  WITH CHECK ((SELECT private.swjtu_is_notice_crawler()));

CREATE POLICY campus_notices_public_read ON public.campus_notices
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY campus_notices_crawler_insert ON public.campus_notices
  FOR INSERT TO authenticated WITH CHECK ((SELECT private.swjtu_is_notice_crawler()));
CREATE POLICY campus_notices_crawler_update ON public.campus_notices
  FOR UPDATE TO authenticated USING ((SELECT private.swjtu_is_notice_crawler()))
  WITH CHECK ((SELECT private.swjtu_is_notice_crawler()));

NOTIFY pgrst, 'reload schema';
