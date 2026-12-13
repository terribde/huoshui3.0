SET LOCAL lock_timeout = '5s';

ALTER TABLE public.user_profiles
  ADD COLUMN jw_assistant_unlocked_at timestamptz;

COMMENT ON COLUMN public.user_profiles.jw_assistant_unlocked_at IS
  'Permanent JTjwwork entitlement; NULL means the feature has not been unlocked.';

INSERT INTO public.point_rules (action_code, label, points_delta, is_active)
VALUES ('jw_assistant_unlock', '解锁教务助手', -200, true);

CREATE FUNCTION private.unlock_jw_assistant() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  user_id text := auth.uid()::text;
  balance integer;
  unlocked_at timestamptz;
  price_delta integer;
  action_label text;
BEGIN
  IF user_id IS NULL THEN
    RAISE EXCEPTION '请先登录' USING ERRCODE = '42501';
  END IF;

  PERFORM private.swjtu_ensure_profile(user_id);

  SELECT p.points, p.jw_assistant_unlocked_at INTO STRICT balance, unlocked_at
  FROM public.user_profiles p
  WHERE p.id = user_id
  FOR UPDATE;

  IF unlocked_at IS NOT NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'points', balance, 'unlocked_at', unlocked_at, 'already_unlocked', true
    );
  END IF;

  SELECT r.points_delta, r.label INTO price_delta, action_label
  FROM public.point_rules r
  WHERE r.action_code = 'jw_assistant_unlock' AND r.is_active;

  IF price_delta IS NULL OR price_delta >= 0 THEN
    RAISE EXCEPTION '教务助手解锁规则不可用';
  END IF;

  IF balance + price_delta < 0 THEN
    RAISE EXCEPTION 'insufficient points: 积分不足';
  END IF;

  UPDATE public.user_profiles AS p
  SET points = p.points + price_delta,
      jw_assistant_unlocked_at = pg_catalog.statement_timestamp()
  WHERE p.id = user_id
  RETURNING p.points, p.jw_assistant_unlocked_at INTO balance, unlocked_at;

  INSERT INTO public.point_transactions (id, user_id, action, action_code, amount, balance_after)
  VALUES (
    pg_catalog.gen_random_uuid()::text, user_id, action_label, 'jw_assistant_unlock',
    price_delta, balance
  );

  RETURN pg_catalog.jsonb_build_object(
    'points', balance, 'unlocked_at', unlocked_at, 'already_unlocked', false
  );
END;
$$;

CREATE FUNCTION public.unlock_jw_assistant() RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT private.unlock_jw_assistant();
$$;

REVOKE ALL ON FUNCTION private.unlock_jw_assistant() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.unlock_jw_assistant() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.unlock_jw_assistant() TO authenticated;
GRANT EXECUTE ON FUNCTION public.unlock_jw_assistant() TO authenticated;
