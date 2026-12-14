-- =============================================================================
-- Routine database backup (ccshau_ objects only)
--   * ccshau_db_backup_settings  – schedule + email/SharePoint config (Admin → Settings)
--   * ccshau_db_backup_runs      – history of backup runs
--   * ccshau_backup_schema_script()      – DDL for every ccshau_ object
--   * ccshau_backup_table_data(...)      – data of one ccshau_ table as INSERT SQL
-- The web app (Vercel cron) stitches these into one restorable .sql script.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ccshau_db_backup_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT true,
  interval_days integer NOT NULL DEFAULT 7 CHECK (interval_days BETWEEN 1 AND 90),
  run_hour_ist smallint NOT NULL DEFAULT 2 CHECK (run_hour_ist BETWEEN 0 AND 23),
  email_to text[] NOT NULL DEFAULT ARRAY['membership@siyanainfo.com']::text[],
  email_cc text[] NOT NULL DEFAULT '{}'::text[],
  sharepoint_site_url text,
  sharepoint_folder text NOT NULL DEFAULT 'Shared Documents/CCSHAU Database Backups',
  next_run_at timestamptz,
  last_run_at timestamptz,
  last_status text CHECK (last_status IN ('running', 'success', 'failed')),
  last_message text,
  last_file_name text,
  last_file_url text,
  last_file_size_bytes bigint,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users (id) ON DELETE SET NULL
);

INSERT INTO public.ccshau_db_backup_settings (id, next_run_at)
VALUES (
  true,
  -- next 02:00 IST
  (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') + interval '1 day' + interval '2 hours')
    AT TIME ZONE 'Asia/Kolkata'
)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.ccshau_db_backup_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trigger_type text NOT NULL CHECK (trigger_type IN ('schedule', 'manual')),
  triggered_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'success', 'failed')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  file_name text,
  file_url text,
  file_size_bytes bigint,
  table_count integer,
  row_count bigint,
  message text
);

CREATE INDEX IF NOT EXISTS ccshau_idx_db_backup_runs_started_at
  ON public.ccshau_db_backup_runs (started_at DESC);

ALTER TABLE public.ccshau_db_backup_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ccshau_db_backup_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ccshau_db_backup_settings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.ccshau_db_backup_runs FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- ACL helper: GRANT statements for the Supabase API roles found in an ACL.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ccshau_backup_acl_sql(
  p_acl aclitem[],
  p_object_kind text,
  p_object_name text
)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = public, pg_catalog
AS $fn$
  SELECT coalesce(string_agg(
    format(
      'GRANT %s ON %s %s TO %s;',
      x.privilege_type,
      p_object_kind,
      p_object_name,
      CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(r.rolname) END
    ),
    E'\n' ORDER BY r.rolname NULLS FIRST, x.privilege_type
  ) || E'\n', '')
  FROM aclexplode(p_acl) x
  LEFT JOIN pg_roles r ON r.oid = x.grantee
  WHERE x.grantee = 0 OR r.rolname IN ('anon', 'authenticated', 'service_role');
$fn$;

-- -----------------------------------------------------------------------------
-- Schema DDL for all ccshau_ objects in public (+ ccshau storage buckets,
-- storage policies and pg_cron jobs). Returns:
--   { "pre": <types, sequences, tables, functions, column defaults>,
--     "post": <sequence values, constraints, indexes, triggers, RLS, policies, grants, ...>,
--     "tables": [ "ccshau_..." ] }
-- Data is inserted between pre and post (see ccshau_backup_table_data).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ccshau_backup_schema_script()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_pre text := '';
  v_post text := '';
  v_fk text := '';
  v_funcs text := '';
  v_defaults text := '';
  v_tables jsonb := '[]'::jsonb;
  r record;
  v_item record;
  v_cols text;
  v_sig text;
  v_roles text;
BEGIN
  -- ---------------------------------------------------------------- types
  v_pre := v_pre || E'\n-- ===================== TYPES =====================\n';
  FOR r IN
    SELECT t.typname,
           string_agg(quote_literal(e.enumlabel), ', ' ORDER BY e.enumsortorder) AS labels
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    JOIN pg_enum e ON e.enumtypid = t.oid
    WHERE n.nspname = 'public' AND t.typname LIKE 'ccshau\_%'
    GROUP BY t.typname
    ORDER BY t.typname
  LOOP
    v_pre := v_pre || format(E'CREATE TYPE public.%I AS ENUM (%s);\n', r.typname, r.labels);
  END LOOP;

  -- ------------------------------------------------------------ sequences
  v_pre := v_pre || E'\n-- ===================== SEQUENCES =====================\n';
  FOR r IN
    SELECT c.relname, s.seqtypid, s.seqstart, s.seqincrement, s.seqmin, s.seqmax,
           s.seqcache, s.seqcycle
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_sequence s ON s.seqrelid = c.oid
    WHERE n.nspname = 'public' AND c.relkind = 'S' AND c.relname LIKE 'ccshau\_%'
      AND NOT EXISTS (  -- identity sequences are recreated by the column definition
        SELECT 1 FROM pg_depend d
        WHERE d.objid = c.oid AND d.classid = 'pg_class'::regclass AND d.deptype = 'i'
      )
    ORDER BY c.relname
  LOOP
    v_pre := v_pre || format(
      E'CREATE SEQUENCE public.%I AS %s INCREMENT BY %s MINVALUE %s MAXVALUE %s START WITH %s CACHE %s%s;\n',
      r.relname, format_type(r.seqtypid, NULL), r.seqincrement, r.seqmin, r.seqmax,
      r.seqstart, r.seqcache, CASE WHEN r.seqcycle THEN ' CYCLE' ELSE '' END
    );
  END LOOP;

  -- ------------------------------------------------------------ functions
  -- ccshau_ functions plus any trigger function used on a ccshau_ table.
  v_funcs := E'\n-- ===================== FUNCTIONS =====================\n';
  FOR r IN
    SELECT DISTINCT p.oid, n.nspname, p.proname, p.proacl
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE p.prokind IN ('f', 'p')
      AND (
        (n.nspname = 'public' AND p.proname LIKE 'ccshau\_%')
        OR p.oid IN (
          SELECT tg.tgfoid
          FROM pg_trigger tg
          JOIN pg_class tc ON tc.oid = tg.tgrelid
          JOIN pg_namespace tn ON tn.oid = tc.relnamespace
          WHERE NOT tg.tgisinternal AND tn.nspname = 'public' AND tc.relname LIKE 'ccshau\_%'
        )
      )
      AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    ORDER BY n.nspname, p.proname, p.oid
  LOOP
    v_sig := format('%I.%I(%s)', r.nspname, r.proname, pg_get_function_identity_arguments(r.oid));
    v_funcs := v_funcs || pg_get_functiondef(r.oid) || E';\n';
    IF r.proacl IS NOT NULL THEN
      v_funcs := v_funcs
        || format(E'REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role;\n', v_sig)
        || public.ccshau_backup_acl_sql(r.proacl, 'FUNCTION', v_sig);
    END IF;
    v_funcs := v_funcs || E'\n';
  END LOOP;

  -- --------------------------------------------------------------- tables
  v_pre := v_pre || E'\n-- ===================== TABLES =====================\n';
  FOR r IN
    SELECT c.oid, c.relname, c.relrowsecurity, c.relforcerowsecurity, c.relacl
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'ccshau\_%'
    ORDER BY c.relname
  LOOP
    v_tables := v_tables || to_jsonb(r.relname::text);

    SELECT string_agg(
      format('  %I %s', a.attname, format_type(a.atttypid, a.atttypmod))
      || CASE
           WHEN a.attcollation <> 0 AND a.attcollation <> t.typcollation
             THEN format(' COLLATE %s', a.attcollation::regcollation)
           ELSE ''
         END
      || CASE
           WHEN a.attgenerated = 's'
             THEN format(' GENERATED ALWAYS AS (%s) STORED', pg_get_expr(d.adbin, d.adrelid))
           WHEN a.attidentity = 'a' THEN ' GENERATED ALWAYS AS IDENTITY'
           WHEN a.attidentity = 'd' THEN ' GENERATED BY DEFAULT AS IDENTITY'
           ELSE ''
         END
      || CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE '' END,
      E',\n' ORDER BY a.attnum)
    INTO v_cols
    FROM pg_attribute a
    JOIN pg_type t ON t.oid = a.atttypid
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attrelid = r.oid AND a.attnum > 0 AND NOT a.attisdropped;

    v_pre := v_pre || format(E'CREATE TABLE public.%I (\n%s\n);\n', r.relname, coalesce(v_cols, ''));

    -- defaults are applied after functions exist (see COLUMN DEFAULTS)
    SELECT coalesce(string_agg(
      format(E'ALTER TABLE ONLY public.%I ALTER COLUMN %I SET DEFAULT %s;\n',
        r.relname, a.attname, pg_get_expr(d.adbin, d.adrelid)),
      '' ORDER BY a.attnum), '')
    INTO v_cols
    FROM pg_attribute a
    JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attrelid = r.oid AND a.attnum > 0 AND NOT a.attisdropped
      AND a.attgenerated = '' AND a.attidentity = '';
    v_defaults := v_defaults || v_cols;

    IF obj_description(r.oid, 'pg_class') IS NOT NULL THEN
      v_pre := v_pre || format(E'COMMENT ON TABLE public.%I IS %L;\n',
        r.relname, obj_description(r.oid, 'pg_class'));
    END IF;
    FOR v_item IN
      SELECT a.attname, col_description(r.oid, a.attnum) AS descr
      FROM pg_attribute a
      WHERE a.attrelid = r.oid AND a.attnum > 0 AND NOT a.attisdropped
        AND col_description(r.oid, a.attnum) IS NOT NULL
      ORDER BY a.attnum
    LOOP
      v_pre := v_pre || format(E'COMMENT ON COLUMN public.%I.%I IS %L;\n', r.relname, v_item.attname, v_item.descr);
    END LOOP;
    v_pre := v_pre || E'\n';

    -- constraints (post-data). FKs collected separately so they run last.
    FOR v_item IN
      SELECT con.conname, con.contype, con.convalidated, pg_get_constraintdef(con.oid) AS def,
             (rc.relname LIKE 'ccshau\_%' AND rn.nspname = 'public') AS internal_ref
      FROM pg_constraint con
      LEFT JOIN pg_class rc ON rc.oid = con.confrelid
      LEFT JOIN pg_namespace rn ON rn.oid = rc.relnamespace
      WHERE con.conrelid = r.oid AND con.contype IN ('p', 'u', 'c', 'x', 'f')
      ORDER BY CASE con.contype WHEN 'p' THEN 0 WHEN 'u' THEN 1 WHEN 'x' THEN 2 WHEN 'c' THEN 3 ELSE 4 END,
               con.conname
    LOOP
      IF v_item.contype = 'f' THEN
        -- References outside ccshau_ (e.g. auth.users) are added NOT VALID so the
        -- restore does not fail when those rows are not present in the target.
        v_fk := v_fk || format(E'ALTER TABLE ONLY public.%I ADD CONSTRAINT %I %s%s;\n',
          r.relname, v_item.conname, v_item.def,
          CASE WHEN v_item.convalidated AND NOT coalesce(v_item.internal_ref, false) THEN ' NOT VALID' ELSE '' END);
      ELSE
        v_post := v_post || format(E'ALTER TABLE ONLY public.%I ADD CONSTRAINT %I %s;\n',
          r.relname, v_item.conname, v_item.def);
      END IF;
    END LOOP;
  END LOOP;

  -- functions after tables (row types exist), then column defaults (functions exist)
  v_pre := v_pre || v_funcs
    || E'\n-- ===================== COLUMN DEFAULTS =====================\n' || v_defaults;

  -- ----------------------------------------------------------- post-data
  v_post := E'\n-- ===================== SEQUENCE VALUES =====================\n'
    || coalesce((
      SELECT string_agg(
        CASE
          -- identity sequences are created implicitly: look them up by column
          WHEN dep.deptype = 'i' THEN format(
            'SELECT pg_catalog.setval(pg_catalog.pg_get_serial_sequence(%L, %L), %s, true);',
            format('public.%I', tc.relname), a.attname, s.last_value)
          ELSE format('SELECT pg_catalog.setval(%L, %s, true);',
            format('public.%I', s.sequencename), s.last_value)
        END,
        E'\n' ORDER BY s.sequencename) || E'\n'
      FROM pg_sequences s
      JOIN pg_class sc ON sc.relname = s.sequencename
      JOIN pg_namespace sn ON sn.oid = sc.relnamespace AND sn.nspname = s.schemaname
      LEFT JOIN pg_depend dep ON dep.objid = sc.oid AND dep.classid = 'pg_class'::regclass
        AND dep.refclassid = 'pg_class'::regclass AND dep.deptype IN ('a', 'i')
      LEFT JOIN pg_class tc ON tc.oid = dep.refobjid
      LEFT JOIN pg_attribute a ON a.attrelid = dep.refobjid AND a.attnum = dep.refobjsubid
      WHERE s.schemaname = 'public' AND s.last_value IS NOT NULL
        AND (s.sequencename LIKE 'ccshau\_%' OR tc.relname LIKE 'ccshau\_%')
    ), '')
    || E'\n-- ===================== CONSTRAINTS =====================\n'
    || v_post
    || v_fk;

  -- sequence ownership (serial columns)
  FOR r IN
    SELECT sc.relname AS seq, tc.relname AS tbl, a.attname
    FROM pg_class sc
    JOIN pg_namespace sn ON sn.oid = sc.relnamespace
    JOIN pg_depend dep ON dep.objid = sc.oid AND dep.classid = 'pg_class'::regclass
      AND dep.refclassid = 'pg_class'::regclass AND dep.deptype = 'a'
    JOIN pg_class tc ON tc.oid = dep.refobjid
    JOIN pg_attribute a ON a.attrelid = tc.oid AND a.attnum = dep.refobjsubid
    WHERE sn.nspname = 'public' AND sc.relkind = 'S' AND sc.relname LIKE 'ccshau\_%'
    ORDER BY sc.relname
  LOOP
    v_post := v_post || format(E'ALTER SEQUENCE public.%I OWNED BY public.%I.%I;\n', r.seq, r.tbl, r.attname);
  END LOOP;

  -- indexes not created by constraints
  v_post := v_post || E'\n-- ===================== INDEXES =====================\n';
  FOR r IN
    SELECT pg_get_indexdef(i.indexrelid) AS def
    FROM pg_index i
    JOIN pg_class tc ON tc.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = tc.relnamespace
    JOIN pg_class ic ON ic.oid = i.indexrelid
    WHERE n.nspname = 'public' AND tc.relkind = 'r' AND tc.relname LIKE 'ccshau\_%'
      AND NOT EXISTS (SELECT 1 FROM pg_constraint con WHERE con.conindid = i.indexrelid)
    ORDER BY tc.relname, ic.relname
  LOOP
    v_post := v_post || r.def || E';\n';
  END LOOP;

  -- triggers
  v_post := v_post || E'\n-- ===================== TRIGGERS =====================\n';
  FOR r IN
    SELECT pg_get_triggerdef(tg.oid) AS def, tc.relname, tg.tgname, tg.tgenabled
    FROM pg_trigger tg
    JOIN pg_class tc ON tc.oid = tg.tgrelid
    JOIN pg_namespace n ON n.oid = tc.relnamespace
    WHERE NOT tg.tgisinternal AND n.nspname = 'public' AND tc.relname LIKE 'ccshau\_%'
    ORDER BY tc.relname, tg.tgname
  LOOP
    v_post := v_post || r.def || E';\n';
    IF r.tgenabled = 'D' THEN
      v_post := v_post || format(E'ALTER TABLE public.%I DISABLE TRIGGER %I;\n', r.relname, r.tgname);
    END IF;
  END LOOP;

  -- row level security, policies and grants
  v_post := v_post || E'\n-- ===================== RLS, POLICIES, GRANTS =====================\n';
  FOR r IN
    SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity, c.relacl
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'ccshau\_%'
    ORDER BY c.relname
  LOOP
    IF r.relrowsecurity THEN
      v_post := v_post || format(E'ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;\n', r.relname);
    END IF;
    IF r.relforcerowsecurity THEN
      v_post := v_post || format(E'ALTER TABLE public.%I FORCE ROW LEVEL SECURITY;\n', r.relname);
    END IF;
    v_post := v_post
      || format(E'REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated, service_role;\n', r.relname)
      || public.ccshau_backup_acl_sql(r.relacl, 'TABLE', format('public.%I', r.relname));
  END LOOP;

  FOR r IN
    SELECT p.schemaname, p.tablename, p.policyname, p.permissive, p.cmd, p.roles, p.qual, p.with_check
    FROM pg_policies p
    WHERE (p.schemaname = 'public' AND p.tablename LIKE 'ccshau\_%')
       OR (p.schemaname = 'storage' AND p.policyname LIKE 'ccshau\_%')
    ORDER BY p.schemaname, p.tablename, p.policyname
  LOOP
    SELECT string_agg(CASE WHEN role = 'public' THEN 'PUBLIC' ELSE quote_ident(role) END, ', ')
    INTO v_roles
    FROM unnest(r.roles) AS role;

    IF r.schemaname = 'storage' THEN
      v_post := v_post || format(E'DROP POLICY IF EXISTS %I ON storage.%I;\n', r.policyname, r.tablename);
    END IF;
    v_post := v_post || format(E'CREATE POLICY %I ON %I.%I AS %s FOR %s TO %s%s%s;\n',
      r.policyname, r.schemaname, r.tablename, r.permissive, r.cmd, coalesce(v_roles, 'PUBLIC'),
      CASE WHEN r.qual IS NOT NULL THEN format(' USING (%s)', r.qual) ELSE '' END,
      CASE WHEN r.with_check IS NOT NULL THEN format(' WITH CHECK (%s)', r.with_check) ELSE '' END);
  END LOOP;

  -- storage bucket definitions (files themselves are not in the database backup)
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    v_post := v_post || E'\n-- ===================== STORAGE BUCKETS (definitions only) =====================\n';
    FOR r IN EXECUTE $q$
      SELECT format(
        'INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES (%L, %L, %L, %s, %s) ON CONFLICT (id) DO NOTHING;',
        id, name, public,
        coalesce(file_size_limit::text, 'NULL'),
        coalesce(quote_literal(allowed_mime_types::text) || '::text[]', 'NULL')) AS stmt
      FROM storage.buckets
      WHERE id LIKE 'ccshau%'
      ORDER BY id
    $q$
    LOOP
      v_post := v_post || r.stmt || E'\n';
    END LOOP;
  END IF;

  -- pg_cron jobs
  IF to_regclass('cron.job') IS NOT NULL THEN
    v_post := v_post || E'\n-- ===================== PG_CRON JOBS =====================\n';
    FOR r IN EXECUTE $q$
      SELECT jobname, schedule, command FROM cron.job
      WHERE jobname LIKE 'ccshau%' ORDER BY jobname
    $q$
    LOOP
      v_post := v_post || format(
        E'DO $cron$ BEGIN IF to_regnamespace(''cron'') IS NOT NULL THEN PERFORM cron.schedule(%L, %L, %L); END IF; END $cron$;\n',
        r.jobname, r.schedule, r.command);
    END LOOP;
  END IF;

  RETURN jsonb_build_object('pre', v_pre, 'post', v_post, 'tables', v_tables);
END;
$fn$;

-- -----------------------------------------------------------------------------
-- One page of a ccshau_ table as an INSERT statement (NULL when no rows).
-- Values travel as a JSON literal so every column type round-trips exactly.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ccshau_backup_table_data(
  p_table text,
  p_offset integer,
  p_limit integer
)
RETURNS TABLE (sql text, row_count integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_oid oid;
  v_cols text;
  v_has_always boolean;
  v_order text;
  v_json text;
  v_count integer;
BEGIN
  SELECT c.oid INTO v_oid
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = p_table
    AND c.relname LIKE 'ccshau\_%';
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'Not a ccshau_ table: %', p_table;
  END IF;
  IF p_offset IS NULL OR p_offset < 0 OR p_limit IS NULL OR p_limit < 1 OR p_limit > 5000 THEN
    RAISE EXCEPTION 'Invalid page (offset %, limit %)', p_offset, p_limit;
  END IF;

  SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum),
         coalesce(bool_or(a.attidentity = 'a'), false)
  INTO v_cols, v_has_always
  FROM pg_attribute a
  WHERE a.attrelid = v_oid AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '';

  SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY k.ord)
  INTO v_order
  FROM pg_index i
  CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
  JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
  WHERE i.indrelid = v_oid AND i.indisprimary;

  EXECUTE format(
    'SELECT json_agg(row_to_json(s))::text, count(*)::int FROM (SELECT %s FROM public.%I ORDER BY %s OFFSET %s LIMIT %s) s',
    v_cols, p_table, coalesce(v_order, 'ctid'), p_offset, p_limit)
  INTO v_json, v_count;

  IF coalesce(v_count, 0) = 0 THEN
    RETURN QUERY SELECT NULL::text, 0;
    RETURN;
  END IF;

  RETURN QUERY SELECT
    format(E'INSERT INTO public.%I (%s)%s\nSELECT %s FROM json_populate_recordset(NULL::public.%I, %L);\n',
      p_table, v_cols,
      CASE WHEN v_has_always THEN ' OVERRIDING SYSTEM VALUE' ELSE '' END,
      v_cols, p_table, v_json),
    v_count;
END;
$fn$;

REVOKE ALL ON FUNCTION public.ccshau_backup_acl_sql(aclitem[], text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ccshau_backup_schema_script() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ccshau_backup_table_data(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ccshau_backup_acl_sql(aclitem[], text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.ccshau_backup_schema_script() TO service_role;
GRANT EXECUTE ON FUNCTION public.ccshau_backup_table_data(text, integer, integer) TO service_role;
