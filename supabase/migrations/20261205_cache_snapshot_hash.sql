BEGIN;

CREATE INDEX IF NOT EXISTS swjtu_cache_approved_reviews_teacher_idx
  ON public.reviews (teacher_id) WHERE status = 'approved';

-- Install after the community and timetable schemas. Hash the same public
-- payload shipped to Redis, including joined fields and removals.
CREATE OR REPLACE FUNCTION public.swjtu_cache_snapshot(
  p_kind text, p_id text, p_include_rows boolean, p_shards text[]
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = ''
SET timezone = 'UTC'
AS $$
  WITH payloads AS (
    SELECT t.id, t.created_at,
      (SELECT jsonb_object_agg(field.key, field.value)
         FROM jsonb_each(to_jsonb(t)) AS field
         WHERE field.key IN (
           'id', 'name', 'title', 'college', 'college_id', 'campus', 'courses',
           'is_teaching_this_term', 'overall_score', 'review_count', 'attendance_strictness',
           'grading_leniency', 'effort_matters', 'workload_difficulty', 'approachability',
           'teaching_quality', 'has_historical_data', 'tags', 'recent_term_courses', 'rating_version'
         )) || jsonb_build_object(
        'colleges', CASE WHEN c.id IS NOT NULL THEN jsonb_build_object('id', c.id, 'name', c.name) END,
        'course_offerings', coalesce(offerings.items, '[]'::jsonb)
      ) AS payload
    FROM public.teachers t
    LEFT JOIN public.colleges c ON c.id = t.college_id
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object(
        'course_id', o.course_id, 'term_id', o.term_id,
        'courses', CASE WHEN oc.id IS NOT NULL THEN jsonb_build_object('id', oc.id, 'name', oc.name) END,
        'terms', CASE WHEN ot.id IS NOT NULL THEN jsonb_build_object(
          'id', ot.id, 'year_term', ot.year_term, 'is_current', ot.is_current
        ) END
      ) ORDER BY o.id) AS items
      FROM public.course_offerings o
      LEFT JOIN public.courses oc ON oc.id = o.course_id
      LEFT JOIN public.terms ot ON ot.id = o.term_id
      WHERE o.teacher_id = t.id
    ) offerings ON true
    WHERE p_kind = 'teachers'

    UNION ALL

    SELECT r.id, r.created_at, jsonb_build_object(
      'id', r.id, 'teacher_id', r.teacher_id, 'course_id', r.course_id, 'year_term', r.year_term,
      'attendance_strictness', r.attendance_strictness, 'grading_leniency', r.grading_leniency,
      'effort_matters', r.effort_matters, 'workload_difficulty', r.workload_difficulty,
      'approachability', r.approachability, 'teaching_quality', r.teaching_quality, 'comment', r.comment,
      'author_nickname', r.author_nickname, 'is_historical_migrated', r.is_historical_migrated,
      'status', r.status, 'created_at', r.created_at, 'likes', r.likes, 'rating_version', r.rating_version,
      'courses', CASE WHEN c.id IS NOT NULL THEN jsonb_build_object('id', c.id, 'name', c.name) END,
      'teachers', CASE WHEN t.id IS NOT NULL THEN jsonb_build_object('name', t.name) END
    )
    FROM public.reviews r
    LEFT JOIN public.courses c ON c.id = r.course_id
    LEFT JOIN public.teachers t ON t.id = r.teacher_id
    WHERE p_kind = 'reviews' AND r.teacher_id = p_id AND r.status = 'approved'

    UNION ALL

    SELECT t.id::text, t.created_at, jsonb_build_object(
      'id', t.id, 'year_term', t.year_term, 'is_current', t.is_current
    )
    FROM public.terms t
    WHERE p_kind = 'terms'

    UNION ALL

    SELECT s.id::text, s.created_at, jsonb_build_object(
      'id', s.id, 'sectionId', s.id, 'termId', s.term_id,
      'selectionCode', ts.selection_code, 'courseId', ts.course_id,
      'courseCode', ts.course_code, 'courseName', ts.course_name, 'sourceDepartment', ts.source_department,
      'credits', ts.credits, 'nature', ts.nature,
      'campus', CASE ts.section_campus WHEN '西部校区' THEN '犀浦校区' ELSE ts.section_campus END,
      'preferred', ts.preferred, 'capacity', ts.capacity,
      'meetings', jsonb_agg(jsonb_build_object(
        'id', ts.meeting_id, 'sourceIndex', ts.source_index, 'teacherId', ts.teacher_id,
        'teacherName', coalesce(nullif(ts.teacher_name, ''), ts.primary_teacher_name),
        'teacherMatchStatus', ts.teacher_match_status, 'weeks', ts.weeks, 'weekday', ts.weekday,
        'periodStart', ts.period_start, 'periodEnd', ts.period_end,
        'classroomCampus', CASE ts.classroom_campus WHEN '西部校区' THEN '犀浦校区' ELSE ts.classroom_campus END,
        'classroom', ts.classroom, 'groupLabel', ts.group_label, 'rawSchedule', ts.raw_schedule,
        'scheduleStatus', ts.schedule_status
      ) || CASE WHEN ts.raw_location IS NULL THEN '{}'::jsonb
        ELSE jsonb_build_object('rawLocation', replace(ts.raw_location, '西部校区', '犀浦校区')) END
        ORDER BY ts.meeting_id NULLS FIRST)
    )
    FROM public.timetable_schedule ts
    JOIN public.timetable_sections s ON s.id = ts.section_id
    WHERE p_kind = 'timetable' AND ts.term_id = (CASE WHEN p_kind = 'timetable' THEN p_id END)::uuid
    GROUP BY s.id, ts.selection_code, ts.course_id, ts.course_code, ts.course_name,
      ts.source_department, ts.credits, ts.nature, ts.section_campus, ts.preferred, ts.capacity
  ), shard_rows AS MATERIALIZED (
    SELECT id, coalesce(to_char(created_at, 'YYYY-MM'), 'unknown') || ':' || left(md5(id), 1) AS shard,
      payload::text AS payload
    FROM payloads
  ), digests AS (
    SELECT shard, encode(sha256(convert_to(string_agg(md5(id) || ':' || payload, E'\n'
      ORDER BY id COLLATE "C"), 'UTF8')), 'hex') AS hash
    FROM shard_rows GROUP BY shard
  )
  SELECT jsonb_build_object(
    'hash', encode(sha256(convert_to(coalesce(string_agg(shard || ':' || hash, E'\n' ORDER BY shard COLLATE "C"), ''), 'UTF8')), 'hex'),
    'shards', coalesce(jsonb_object_agg(shard, hash), '{}'::jsonb),
    'rows', CASE WHEN p_include_rows THEN (
      SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'shard', shard, 'payload', payload)), '[]'::jsonb)
      FROM shard_rows
      WHERE p_shards IS NULL OR shard = ANY(p_shards)
    ) END
  )
  FROM digests;
$$;

REVOKE ALL ON FUNCTION public.swjtu_cache_snapshot(text, text, boolean, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.swjtu_cache_snapshot(text, text, boolean, text[]) TO anon;

COMMIT;
