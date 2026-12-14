/**
 * Assembles one restorable SQL script for every ccshau_ database object:
 * types, sequences, tables, functions, data, constraints, indexes, triggers,
 * RLS policies, grants, ccshau storage bucket definitions and pg_cron jobs.
 * DDL and data come from the ccshau_backup_* SQL functions.
 *
 * The script is streamed to `write` piece by piece (the live database is
 * ~200 MB of SQL), so the caller can compress it on the fly.
 */

export interface BackupSchemaPayload {
  pre: string;
  post: string;
  tables: string[];
}

export interface BackupSource {
  schema(): Promise<BackupSchemaPayload>;
  tableData(table: string, offset: number, limit: number): Promise<{ sql: string | null; rowCount: number }>;
}

export type BackupSink = (chunk: string) => void | Promise<void>;

export interface BuiltBackupSummary {
  tableCount: number;
  rowCount: number;
}

/** Rows per data request (some tables hold large HTML/image content). */
export const BACKUP_PAGE_SIZE = 100;

export async function buildBackupScript(
  source: BackupSource,
  meta: { generatedAt: Date; sourceLabel: string },
  write: BackupSink,
): Promise<BuiltBackupSummary> {
  const schema = await source.schema();
  let rowCount = 0;

  await write(`-- =============================================================================
-- CCSHAU Website — database backup (ccshau_ objects only)
-- =============================================================================
-- Generated : ${meta.generatedAt.toISOString()}
-- Source    : ${meta.sourceLabel}
-- Tables    : ${schema.tables.length}
--
-- Contains : types, sequences, tables, functions, all table data, constraints,
--            indexes, triggers, RLS policies, grants, ccshau storage bucket
--            definitions and ccshau pg_cron jobs.
-- Not included: Storage files (images/PDFs) and Supabase Auth users (auth.users).
--            Foreign keys to auth.users are restored NOT VALID.
--
-- Restore into an EMPTY Supabase project (as postgres):
--   gunzip <file>.sql.gz
--   psql "<connection string>" --single-transaction -v ON_ERROR_STOP=1 -f <file>.sql
-- =============================================================================

SET statement_timeout = 0;
SET lock_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SET check_function_bodies = false;
SET client_min_messages = warning;
SET search_path = public, pg_catalog;
`);

  await write(schema.pre);
  await write("\n-- ===================== DATA =====================\n");

  for (const table of schema.tables) {
    let tableRows = 0;
    for (let offset = 0; ; offset += BACKUP_PAGE_SIZE) {
      const page = await source.tableData(table, offset, BACKUP_PAGE_SIZE);
      if (!page.sql || page.rowCount === 0) break;
      await write(page.sql);
      tableRows += page.rowCount;
      if (page.rowCount < BACKUP_PAGE_SIZE) break;
    }
    await write(`-- ${table}: ${tableRows} row(s)\n`);
    rowCount += tableRows;
  }

  await write(schema.post);
  await write(`\n-- ===================== END OF BACKUP (${rowCount} rows) =====================\n`);

  return { tableCount: schema.tables.length, rowCount };
}
