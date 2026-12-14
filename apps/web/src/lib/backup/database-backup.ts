import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createGzip } from "node:zlib";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  BACKUP_EMAIL_LINK_DAYS,
  BACKUP_FOLDER,
  createBackupLink,
  pruneOldBackups,
  uploadBackupBlob,
} from "@/lib/backup/azure-store";
import { buildBackupEmail } from "@/lib/backup/backup-email";
import { buildBackupScript, type BackupSchemaPayload } from "@/lib/backup/build-script";
import { nextRunAfter } from "@/lib/backup/schedule";
import { Functions, Tables } from "@/lib/database/names";
import { sendDatabaseBackupEmail } from "@/lib/power-automate/send";
import { getSiteUrl } from "@/lib/supabase/env";

export interface DbBackupSettings {
  id: boolean;
  enabled: boolean;
  interval_days: number;
  run_hour_ist: number;
  /** Recipients of the "backup ready" email (editable in Admin → Settings → Database backup). */
  email_to: string[];
  email_cc: string[];
  /** Added by migration 20261214130000; absent before it is applied (default 12). */
  keep_last?: number;
  next_run_at: string | null;
  last_run_at: string | null;
  last_status: "running" | "success" | "failed" | null;
  last_message: string | null;
  /** Azure blob path of the last backup, e.g. 2026/12/ccshau-db-backup-…sql.gz */
  last_file_name: string | null;
  last_file_size_bytes: number | null;
  updated_at: string;
  updated_by: string | null;
}

export interface DbBackupRun {
  id: string;
  trigger_type: "schedule" | "manual";
  triggered_by: string | null;
  status: "running" | "success" | "failed";
  started_at: string;
  finished_at: string | null;
  /** Azure blob path */
  file_name: string | null;
  file_size_bytes: number | null;
  table_count: number | null;
  row_count: number | null;
  message: string | null;
}

export const DEFAULT_KEEP_LAST = 12;
/** A "running" claim older than this is treated as crashed and may be retried. */
const STALE_RUNNING_MS = 20 * 60 * 1000;

export function keepLastOf(settings: Pick<DbBackupSettings, "keep_last">): number {
  const value = Number(settings.keep_last);
  return Number.isInteger(value) && value >= 1 ? value : DEFAULT_KEEP_LAST;
}

export async function getDbBackupSettings(admin: SupabaseClient): Promise<DbBackupSettings | null> {
  const { data, error } = await admin
    .from(Tables.dbBackupSettings)
    .select("*")
    .eq("id", true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as DbBackupSettings | null) ?? null;
}

function staleBefore(now: Date): string {
  return new Date(now.getTime() - STALE_RUNNING_MS).toISOString();
}

/**
 * Atomically claim the scheduled run when it is due. Returns the settings when
 * this caller won the claim, otherwise null. The next run is moved forward in the
 * same update, so overlapping cron calls cannot start two backups.
 */
export async function claimScheduledBackup(
  admin: SupabaseClient,
  now: Date,
): Promise<DbBackupSettings | null> {
  const current = await getDbBackupSettings(admin);
  if (!current?.enabled || !current.next_run_at) return null;
  if (new Date(current.next_run_at).getTime() > now.getTime()) return null;

  const nextRunAt = nextRunAfter(now, current.interval_days, current.run_hour_ist);
  const { error } = await admin
    .from(Tables.dbBackupSettings)
    .update({
      last_status: "running",
      last_run_at: now.toISOString(),
      last_message: "Backup started (scheduled).",
      next_run_at: nextRunAt.toISOString(),
    })
    .eq("id", true)
    .eq("enabled", true)
    .eq("next_run_at", current.next_run_at)
    .or(`last_status.is.null,last_status.neq.running,last_run_at.lt."${staleBefore(now)}"`);
  if (error) throw new Error(error.message);
  return readClaimedSettings(admin, now);
}

/** Atomically claim a manual run (refused while another backup is running). */
export async function claimManualBackup(
  admin: SupabaseClient,
  now: Date,
): Promise<DbBackupSettings | null> {
  const { error } = await admin
    .from(Tables.dbBackupSettings)
    .update({
      last_status: "running",
      last_run_at: now.toISOString(),
      last_message: "Backup started (manual).",
    })
    .eq("id", true)
    .or(`last_status.is.null,last_status.neq.running,last_run_at.lt."${staleBefore(now)}"`);
  if (error) throw new Error(error.message);
  return readClaimedSettings(admin, now);
}

/**
 * The claim update cannot use `.select()`: PostgREST checks the returned row
 * against the same filters, and the claimed row (now "running") no longer passes
 * them, so it always came back empty. Read the row again instead. The claim is
 * ours when it is running with the last_run_at stamp this call wrote.
 */
async function readClaimedSettings(
  admin: SupabaseClient,
  now: Date,
): Promise<DbBackupSettings | null> {
  const row = await getDbBackupSettings(admin);
  if (!row || row.last_status !== "running" || !row.last_run_at) return null;
  return new Date(row.last_run_at).getTime() === now.getTime() ? row : null;
}

/**
 * e.g. db-backups/2026/12/ccshau-db-backup-2026-12-14_0200-IST-<32 hex>.sql.gz
 * (IST date/time). The random token makes the URL unguessable: the site container
 * serves any blob whose exact URL is known.
 */
export function backupBlobPath(now: Date, token: string = randomBytes(16).toString("hex")): string {
  const ist = new Date(now.getTime() + 330 * 60 * 1000).toISOString();
  const stem = `ccshau-db-backup-${ist.slice(0, 10)}_${ist.slice(11, 13)}${ist.slice(14, 16)}-IST-${token}`;
  return `${BACKUP_FOLDER}/${ist.slice(0, 4)}/${ist.slice(5, 7)}/${stem}.sql.gz`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes) return "—";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** File name without the random token (safe to show and to put in emails). */
export function backupDisplayName(path: string): string {
  return (path.split("/").pop() ?? path).replace(/-[0-9a-f]{32}(?=\.sql\.gz$)/, "");
}

export function emailListOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim() !== "") : [];
}

/**
 * Emails To/CC a download link valid for BACKUP_EMAIL_LINK_DAYS. Never throws:
 * the backup itself already succeeded, so the outcome is returned as a note for
 * the run message.
 */
async function emailBackupLink(params: {
  path: string;
  settings: DbBackupSettings;
  generatedAt: Date;
  sizeBytes: number;
  rawBytes: number;
  tableCount: number;
  rowCount: number;
  trigger: "schedule" | "manual";
}): Promise<string> {
  const to = emailListOf(params.settings.email_to);
  const cc = emailListOf(params.settings.email_cc);
  if (to.length === 0) return "No email sent (no To address set).";
  try {
    const expiresAt = new Date(Date.now() + BACKUP_EMAIL_LINK_DAYS * 24 * 60 * 60 * 1000);
    const downloadUrl = await createBackupLink(params.path, expiresAt, { checkExists: false });
    const siteUrl = getSiteUrl();
    const email = buildBackupEmail({
      fileName: backupDisplayName(params.path),
      downloadUrl,
      expiresAt,
      generatedAt: params.generatedAt,
      sizeLabel: formatBytes(params.sizeBytes),
      rawSizeLabel: formatBytes(params.rawBytes),
      tableCount: params.tableCount,
      rowCount: params.rowCount,
      trigger: params.trigger,
      adminPageUrl: siteUrl ? `${siteUrl.replace(/\/$/, "")}/admin/settings/database-backup` : null,
    });
    const result = await sendDatabaseBackupEmail({
      to,
      cc,
      subject: email.subject,
      htmlBody: email.htmlBody,
      textBody: email.textBody,
      downloadUrl,
      expiresAt: expiresAt.toISOString(),
    });
    const recipients = `${to.length} To${cc.length ? ` + ${cc.length} CC` : ""}`;
    return result.sent
      ? `Email with a ${BACKUP_EMAIL_LINK_DAYS}-day link sent (${recipients}).`
      : `Email NOT sent: ${result.message}.`;
  } catch (error) {
    return `Email NOT sent: ${error instanceof Error ? error.message : "unknown error"}.`;
  }
}

export interface BackupRunResult {
  ok: boolean;
  runId: string | null;
  message: string;
  path?: string;
}

/**
 * Generate the backup script (gzipped while it is produced), upload it to the
 * private Azure backup container, prune old backups and record the outcome.
 * The caller must have claimed the run first (claimScheduledBackup / claimManualBackup).
 */
export async function runDatabaseBackup(
  admin: SupabaseClient,
  params: { trigger: "schedule" | "manual"; triggeredBy: string | null; settings: DbBackupSettings },
): Promise<BackupRunResult> {
  const startedAt = new Date();

  const { data: run } = await admin
    .from(Tables.dbBackupRuns)
    .insert({ trigger_type: params.trigger, triggered_by: params.triggeredBy, status: "running" })
    .select("id")
    .single();
  const runId = (run?.id as string | undefined) ?? null;

  try {
    const supabaseHost = (() => {
      try {
        return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").host || "Supabase";
      } catch {
        return "Supabase";
      }
    })();

    // Stream the ~200 MB script through gzip; only the compressed bytes are kept.
    const gzip = createGzip({ level: 6 });
    const compressed: Buffer[] = [];
    gzip.on("data", (chunk: Buffer) => compressed.push(chunk));
    const finished = once(gzip, "end");
    let rawBytes = 0;

    const summary = await buildBackupScript(
      {
        async schema() {
          const { data, error } = await admin.rpc(Functions.backupSchemaScript);
          if (error) throw new Error(`Schema export failed: ${error.message}`);
          return data as BackupSchemaPayload;
        },
        async tableData(table, offset, limit) {
          const { data, error } = await admin.rpc(Functions.backupTableData, {
            p_table: table,
            p_offset: offset,
            p_limit: limit,
          });
          if (error) throw new Error(`Data export failed for ${table}: ${error.message}`);
          const row = (Array.isArray(data) ? data[0] : data) as
            | { sql: string | null; row_count: number }
            | undefined;
          return { sql: row?.sql ?? null, rowCount: row?.row_count ?? 0 };
        },
      },
      { generatedAt: startedAt, sourceLabel: supabaseHost },
      async (chunk) => {
        rawBytes += Buffer.byteLength(chunk);
        if (!gzip.write(chunk)) await once(gzip, "drain");
      },
    );
    gzip.end();
    await finished;

    const content = Buffer.concat(compressed);
    const generatedMs = Date.now() - startedAt.getTime();
    const path = backupBlobPath(startedAt);
    const uploadStartedMs = Date.now();
    await uploadBackupBlob(path, content, {
      tables: String(summary.tableCount),
      rows: String(summary.rowCount),
      rawbytes: String(rawBytes),
      trigger: params.trigger,
    });

    const uploadMs = Date.now() - uploadStartedMs;
    const pruned = await pruneOldBackups(keepLastOf(params.settings)).catch(() => [] as string[]);

    let message =
      `Backup uploaded to Azure: ${summary.tableCount} tables, ` +
      `${summary.rowCount.toLocaleString("en-IN")} rows, ${formatBytes(content.byteLength)} ` +
      `(gzip of ${formatBytes(rawBytes)} SQL). Generated in ${Math.round(generatedMs / 1000)} s, ` +
      `uploaded in ${Math.round(uploadMs / 1000)} s` +
      (pruned.length ? `. Removed ${pruned.length} old backup(s).` : ".");
    const emailNote = await emailBackupLink({
      path,
      settings: params.settings,
      generatedAt: startedAt,
      sizeBytes: content.byteLength,
      rawBytes,
      tableCount: summary.tableCount,
      rowCount: summary.rowCount,
      trigger: params.trigger,
    });
    message += ` ${emailNote}`;
    console.info(`[database-backup] ${message}`);
    const finishedAt = new Date().toISOString();

    if (runId) {
      await admin
        .from(Tables.dbBackupRuns)
        .update({
          status: "success",
          finished_at: finishedAt,
          file_name: path,
          file_url: null,
          file_size_bytes: content.byteLength,
          table_count: summary.tableCount,
          row_count: summary.rowCount,
          message,
        })
        .eq("id", runId);
    }
    await admin
      .from(Tables.dbBackupSettings)
      .update({
        last_status: "success",
        last_message: message,
        last_file_name: path,
        last_file_url: null,
        last_file_size_bytes: content.byteLength,
      })
      .eq("id", true);

    return { ok: true, runId, message, path };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Backup failed.";
    const finishedAt = new Date().toISOString();
    if (runId) {
      await admin
        .from(Tables.dbBackupRuns)
        .update({ status: "failed", finished_at: finishedAt, message })
        .eq("id", runId);
    }
    await admin
      .from(Tables.dbBackupSettings)
      .update({ last_status: "failed", last_message: message })
      .eq("id", true);
    console.error("[db-backup] failed:", message);
    return { ok: false, runId, message };
  }
}
