"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";

import { writeAuditLog } from "@/lib/auth/audit";
import { requireAdminWithRoles } from "@/lib/auth/session";
import {
  BACKUP_EMAIL_LINK_DAYS,
  createBackupDownloadUrl,
  getBackupContainerName,
  getBackupStorageAccountName,
  isBackupStorageConfigured,
  listBackupBlobs,
  type StoredBackup,
} from "@/lib/backup/azure-store";
import {
  claimManualBackup,
  getDbBackupSettings,
  keepLastOf,
  runDatabaseBackup,
  type DbBackupRun,
  type DbBackupSettings,
} from "@/lib/backup/database-backup";
import { scheduleNextRun } from "@/lib/backup/schedule";
import { Tables } from "@/lib/database/names";
import { getPowerAutomateConfig } from "@/lib/power-automate/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { fail, ok, type ActionResult } from "@/lib/types/action-result";
import { databaseBackupSettingsSchema } from "@/lib/validations/database-backup";

const BACKUP_ROLES = ["super_admin"] as const;
const PAGE_PATH = "/admin/settings/database-backup";

export interface DatabaseBackupAdminView {
  settings: DbBackupSettings | null;
  keepLast: number;
  /** false until migration 20261214130000 adds keep_last */
  keepLastEditable: boolean;
  runs: DbBackupRun[];
  backups: StoredBackup[];
  backupsError: string | null;
  storageConfigured: boolean;
  storageAccount: string | null;
  container: string;
  cronConfigured: boolean;
  emailConfigured: boolean;
  emailLinkDays: number;
  setupError: string | null;
}

export async function getDatabaseBackupAdminView(): Promise<DatabaseBackupAdminView> {
  await requireAdminWithRoles([...BACKUP_ROLES]);
  const storageConfigured = isBackupStorageConfigured();
  const base = {
    storageConfigured,
    storageAccount: getBackupStorageAccountName(),
    container: getBackupContainerName(),
    cronConfigured: Boolean(process.env.CRON_SECRET),
    emailConfigured: getPowerAutomateConfig().isConfigured,
    emailLinkDays: BACKUP_EMAIL_LINK_DAYS,
  };

  let backups: StoredBackup[] = [];
  let backupsError: string | null = null;
  if (storageConfigured) {
    try {
      backups = await listBackupBlobs();
    } catch (error) {
      backupsError = error instanceof Error ? error.message : "Could not list backups in Azure.";
    }
  }

  const admin = createAdminClient();
  if (!admin) {
    return {
      ...base,
      settings: null,
      keepLast: 12,
      keepLastEditable: false,
      runs: [],
      backups,
      backupsError,
      setupError: "Database not configured.",
    };
  }

  try {
    const settings = await getDbBackupSettings(admin);
    const { data: runs } = await admin
      .from(Tables.dbBackupRuns)
      .select("*")
      .order("started_at", { ascending: false })
      .limit(10);
    return {
      ...base,
      settings,
      keepLast: settings ? keepLastOf(settings) : 12,
      keepLastEditable: Boolean(settings && "keep_last" in settings),
      runs: (runs as DbBackupRun[] | null) ?? [],
      backups,
      backupsError,
      setupError: settings ? null : "Backup settings row is missing. Apply the database migration.",
    };
  } catch (error) {
    return {
      ...base,
      settings: null,
      keepLast: 12,
      keepLastEditable: false,
      runs: [],
      backups,
      backupsError,
      setupError:
        error instanceof Error
          ? `${error.message} — apply migration 20261214120000_db_backup_automation.sql.`
          : "Could not load backup settings.",
    };
  }
}

export async function updateDatabaseBackupSettingsAction(formData: FormData): Promise<ActionResult> {
  try {
    const session = await requireAdminWithRoles([...BACKUP_ROLES]);
    const parsed = databaseBackupSettingsSchema.safeParse({
      enabled: formData.get("enabled") === "on",
      intervalDays: formData.get("intervalDays"),
      runHourIst: formData.get("runHourIst"),
      keepLast: formData.get("keepLast") ?? 12,
      emailTo: formData.get("emailTo") ?? "",
      emailCc: formData.get("emailCc") ?? "",
    });
    if (!parsed.success) {
      return fail("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const admin = createAdminClient();
    if (!admin) return fail("Database not configured.");

    const current = await getDbBackupSettings(admin);
    if (!current) return fail("Backup settings row is missing. Apply the database migration.");

    const input = parsed.data;
    const nextRunAt = scheduleNextRun({
      now: new Date(),
      lastRunAt: current.last_run_at ? new Date(current.last_run_at) : null,
      intervalDays: input.intervalDays,
      runHourIst: input.runHourIst,
    });

    const { error } = await admin
      .from(Tables.dbBackupSettings)
      .update({
        enabled: input.enabled,
        interval_days: input.intervalDays,
        run_hour_ist: input.runHourIst,
        email_to: input.emailTo,
        email_cc: input.emailCc,
        // keep_last exists only once migration 20261214130000 is applied
        ...("keep_last" in current ? { keep_last: input.keepLast } : {}),
        next_run_at: nextRunAt.toISOString(),
        updated_at: new Date().toISOString(),
        updated_by: session.userId,
      })
      .eq("id", true);
    if (error) return fail(error.message);

    await writeAuditLog({
      userId: session.userId,
      action: "update",
      entityType: "db_backup_settings",
      entityId: "1",
      details: {
        enabled: input.enabled,
        interval_days: input.intervalDays,
        run_hour_ist: input.runHourIst,
        keep_last: input.keepLast,
        email_to: input.emailTo,
        email_cc: input.emailCc,
      },
    });

    revalidatePath(PAGE_PATH);
    return ok(undefined);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Failed to save backup settings.");
  }
}

/** Starts a backup now; it finishes in the background (page maxDuration applies). */
export async function runDatabaseBackupNowAction(): Promise<ActionResult> {
  try {
    const session = await requireAdminWithRoles([...BACKUP_ROLES]);
    if (!isBackupStorageConfigured()) {
      return fail("Azure Storage is not configured on the server.");
    }

    const admin = createAdminClient();
    if (!admin) return fail("Database not configured.");

    const settings = await claimManualBackup(admin, new Date());
    if (!settings) return fail("A backup is already running. Refresh in a few minutes.");

    await writeAuditLog({
      userId: session.userId,
      action: "create",
      entityType: "db_backup_run",
      details: { trigger: "manual" },
    });

    after(async () => {
      await runDatabaseBackup(admin, {
        trigger: "manual",
        triggeredBy: session.userId,
        settings,
      });
    });

    revalidatePath(PAGE_PATH);
    return ok(undefined);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Failed to start backup.");
  }
}

/** 15-minute download link for one backup (super admin only, audited). */
export async function getDatabaseBackupDownloadUrlAction(
  path: string,
): Promise<ActionResult<{ url: string }>> {
  try {
    const session = await requireAdminWithRoles([...BACKUP_ROLES]);
    const url = await createBackupDownloadUrl(path);
    await writeAuditLog({
      userId: session.userId,
      action: "update",
      entityType: "db_backup_download",
      details: { path },
    });
    return ok({ url });
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Could not create download link.");
  }
}
