import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The fresh schema already includes P1. The deployed P1 migration is deliberately
// not replayed here. Keep schema-only timetable DDL before its dependent RPC;
// no course CSV or generated business-data import belongs in this sequence.
const stages = [
  ['supabase_schema.sql', true],
  ['supabase/migrations/20260926_community_v2.sql', true],
  ['scripts/timetable/schema.sql', false],
  ['supabase/migrations/20261001_notices.sql', true],
  ['supabase/migrations/20261008_review_deletion.sql', true],
  ['supabase/migrations/20261205_cache_snapshot_hash.sql', true],
  ['supabase/migrations/20261206071424_campus_archive_notices.sql', false],
  ['supabase/ai-billing.sql', true],
  ['supabase/migrations/20261207051735_add_jw_assistant_points_unlock.sql', false],
  ['supabase/migrations/20261223042001_notice_categories_and_original_urls.sql', false],
];

export function buildFreshDatabaseSql() {
  const header = `-- Empty Supabase project only. Run via psql with ON_ERROR_STOP=1; not for upgrades.
DO $$ BEGIN
  IF to_regclass('auth.users') IS NULL OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION 'Supabase Auth primitives are required';
  END IF;
  IF to_regclass('public.teachers') IS NOT NULL OR to_regclass('public.user_profiles') IS NOT NULL THEN
    RAISE EXCEPTION 'This bootstrap requires an empty application schema; use the upgrade workflow';
  END IF;
END $$;`;
  const scripts = stages.map(([path, hasTransaction]) => {
    const sql = readFileSync(new URL('../' + path, import.meta.url), 'utf8').trimEnd();
    return `-- Source: ${path}\n${hasTransaction ? sql : `BEGIN;\n${sql}\nCOMMIT;`}`;
  });
  return [header, ...scripts].join('\n\n') + '\n';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(buildFreshDatabaseSql());
}
