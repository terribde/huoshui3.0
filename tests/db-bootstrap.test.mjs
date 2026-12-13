import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { buildFreshDatabaseSql } from '../scripts/build-db-bootstrap.mjs';

test('empty Supabase schema installs timetable before cache, with notices and point APIs', async () => {
  const db = new PGlite();
  try {
    // Platform-managed primitives provided by Supabase in a fresh project.
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      GRANT USAGE ON SCHEMA auth,public TO anon,authenticated,service_role;
    `);
    await db.exec(buildFreshDatabaseSql());
    const { rows: [schema] } = await db.query(`
      SELECT to_regclass('public.timetable_schedule') IS NOT NULL AS timetable,
             to_regclass('public.campus_notices') IS NOT NULL AS notices,
             to_regprocedure('public.unlock_jw_assistant()') IS NOT NULL AS jw,
             has_function_privilege('service_role', 'public.ai_reserve_points(text,uuid,text,integer)', 'EXECUTE') AS ai_service,
             has_function_privilege('anon', 'public.ai_reserve_points(text,uuid,text,integer)', 'EXECUTE') AS ai_anon
    `);
    assert.deepEqual(schema, { timetable: true, notices: true, jw: true, ai_service: true, ai_anon: false });
    await db.exec('SET ROLE anon');
    await db.query('SELECT * FROM public.swjtu_cache_snapshot(NULL, NULL, false, ARRAY[]::text[])');
    await db.exec('RESET ROLE');
    await assert.rejects(db.exec(buildFreshDatabaseSql()), /bootstrap requires an empty application schema/);
  } finally {
    await db.close();
  }
});
