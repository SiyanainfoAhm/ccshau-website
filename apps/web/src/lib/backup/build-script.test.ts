import { describe, expect, it, vi } from "vitest";

import { databaseBackupSettingsSchema, parseEmailList } from "@/lib/validations/database-backup";

vi.mock("server-only", () => ({}));

import { BACKUP_BLOB_PATTERN, backupsToPrune, sortBackupsNewestFirst } from "./azure-store";
import { BACKUP_PAGE_SIZE, buildBackupScript, type BackupSource } from "./build-script";
import { buildBackupEmail } from "./backup-email";
import { backupBlobPath, backupDisplayName, emailListOf, keepLastOf } from "./database-backup";

function fakeSource(rowsByTable: Record<string, number>): BackupSource & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async schema() {
      return { pre: "-- PRE\n", post: "-- POST\n", tables: Object.keys(rowsByTable) };
    },
    async tableData(table, offset, limit) {
      calls.push(`${table}@${offset}`);
      const remaining = Math.max(0, rowsByTable[table] - offset);
      const count = Math.min(limit, remaining);
      return { sql: count ? `INSERT ${table} ${offset}+${count};\n` : null, rowCount: count };
    },
  };
}

describe("buildBackupScript", () => {
  it("streams header, schema, paged data, then post-data", async () => {
    const source = fakeSource({ ccshau_a: BACKUP_PAGE_SIZE * 2 + 5, ccshau_b: 0, ccshau_c: BACKUP_PAGE_SIZE });
    const chunks: string[] = [];
    const summary = await buildBackupScript(
      source,
      { generatedAt: new Date("2026-12-14T00:00:00Z"), sourceLabel: "test" },
      (chunk) => {
        chunks.push(chunk);
      },
    );

    expect(summary).toEqual({ tableCount: 3, rowCount: BACKUP_PAGE_SIZE * 3 + 5 });
    // full pages fetch one more page to confirm the end; short pages stop
    expect(source.calls).toEqual([
      "ccshau_a@0",
      `ccshau_a@${BACKUP_PAGE_SIZE}`,
      `ccshau_a@${BACKUP_PAGE_SIZE * 2}`,
      "ccshau_b@0",
      "ccshau_c@0",
      `ccshau_c@${BACKUP_PAGE_SIZE}`,
    ]);

    const sql = chunks.join("");
    expect(chunks.length).toBeGreaterThan(5); // written piece by piece, not one big string
    expect(sql.indexOf("SET check_function_bodies = false;")).toBeLessThan(sql.indexOf("-- PRE"));
    expect(sql.indexOf("-- PRE")).toBeLessThan(sql.indexOf("INSERT ccshau_a 0"));
    expect(sql.indexOf("INSERT ccshau_c 0")).toBeLessThan(sql.indexOf("-- POST"));
    expect(sql).toContain("-- ccshau_b: 0 row(s)");
  });
});

describe("backup files in Azure", () => {
  it("names files by IST date/time inside year/month folders", () => {
    // 20:30 UTC on 14 Dec = 02:00 IST on 15 Dec
    const token = "0123456789abcdef0123456789abcdef";
    const path = backupBlobPath(new Date("2026-12-14T20:30:00Z"), token);
    expect(path).toBe(`db-backups/2026/12/ccshau-db-backup-2026-12-15_0200-IST-${token}.sql.gz`);
    expect(BACKUP_BLOB_PATTERN.test(path)).toBe(true);
    expect(BACKUP_BLOB_PATTERN.test("manual-uploads/2026/12/notice.pdf")).toBe(false);
    // no random token, or outside the backup folder → not a backup file
    expect(BACKUP_BLOB_PATTERN.test("db-backups/2026/12/ccshau-db-backup-2026-12-15_0200-IST.sql.gz")).toBe(false);
    expect(BACKUP_BLOB_PATTERN.test(`news/2026/12/ccshau-db-backup-2026-12-15_0200-IST-${token}.sql.gz`)).toBe(false);
  });

  it("adds a different unguessable token to every file name", () => {
    const now = new Date("2026-12-14T20:30:00Z");
    const first = backupBlobPath(now);
    const second = backupBlobPath(now);
    expect(BACKUP_BLOB_PATTERN.test(first)).toBe(true);
    expect(first).not.toBe(second);
  });

  it("keeps the newest N backups and prunes the rest", () => {
    const items = [
      "2026/11/ccshau-db-backup-2026-11-30_0200-IST.sql.gz",
      "2026/12/ccshau-db-backup-2026-12-14_0200-IST.sql.gz",
      "2026/12/ccshau-db-backup-2026-12-07_0200-IST.sql.gz",
      "2027/01/ccshau-db-backup-2027-01-04_0200-IST.sql.gz",
    ].map((path) => ({ path, sizeBytes: 1, lastModified: null }));

    expect(sortBackupsNewestFirst(items)[0].path).toContain("2027-01-04");
    expect(backupsToPrune(items, 2)).toEqual([
      "2026/12/ccshau-db-backup-2026-12-07_0200-IST.sql.gz",
      "2026/11/ccshau-db-backup-2026-11-30_0200-IST.sql.gz",
    ]);
    // never prunes the newest backup, even with a bad setting
    expect(backupsToPrune(items, 0)).toHaveLength(3);
  });

  it("defaults retention to 12 when keep_last is missing or invalid", () => {
    expect(keepLastOf({})).toBe(12);
    expect(keepLastOf({ keep_last: 0 })).toBe(12);
    expect(keepLastOf({ keep_last: 5 })).toBe(5);
  });
});

describe("backup settings validation", () => {
  it("validates schedule and retention", () => {
    const bad = databaseBackupSettingsSchema.safeParse({
      enabled: true,
      intervalDays: "0",
      runHourIst: "24",
      keepLast: "0",
      emailTo: "",
      emailCc: "",
    });
    expect(bad.success).toBe(false);
    const errors = bad.success ? {} : bad.error.flatten().fieldErrors;
    expect(Object.keys(errors).sort()).toEqual(["intervalDays", "keepLast", "runHourIst"]);

    const good = databaseBackupSettingsSchema.safeParse({
      enabled: true,
      intervalDays: "7",
      runHourIst: "2",
      keepLast: "12",
      emailTo: "Backup.Owner@example.com; second@example.com",
      emailCc: "",
    });
    expect(good.success && good.data.keepLast).toBe(12);
    expect(good.success && good.data.emailTo).toEqual(["backup.owner@example.com", "second@example.com"]);
    expect(good.success && good.data.emailCc).toEqual([]);
  });

  it("parses To/CC lists and rejects bad addresses", () => {
    expect(parseEmailList(" a@example.com,b@example.com ;\n a@example.com ")).toEqual([
      "a@example.com",
      "b@example.com",
    ]);
    const bad = databaseBackupSettingsSchema.safeParse({
      enabled: true,
      intervalDays: "7",
      runHourIst: "2",
      keepLast: "12",
      emailTo: "ok@example.com, not-an-email",
      emailCc: "",
    });
    expect(bad.success).toBe(false);
    const errors = bad.success ? {} : bad.error.flatten().fieldErrors;
    expect(Object.keys(errors)).toEqual(["emailTo"]);
  });
});

describe("backup email", () => {
  const input = {
    fileName: "ccshau-db-backup-2026-12-15_0200-IST.sql.gz",
    downloadUrl: "https://example.blob.core.windows.net/c/db-backups/x.sql.gz?sv=1&sig=abc",
    expiresAt: new Date("2027-01-14T20:30:00Z"),
    generatedAt: new Date("2026-12-14T20:30:00Z"),
    sizeLabel: "43.4 MB",
    rawSizeLabel: "206.8 MB",
    tableCount: 49,
    rowCount: 25120,
    trigger: "schedule" as const,
    adminPageUrl: "https://www.example.org/admin/settings/database-backup",
  };

  it("includes the link, its expiry and the backup details", () => {
    const email = buildBackupEmail(input);
    expect(email.subject).toBe("CCSHAU website database backup — 15 Dec 2026, 02:00 IST (43.4 MB)");
    expect(email.textBody).toContain(input.downloadUrl);
    expect(email.textBody).toContain("Link expires: 15 Jan 2027, 02:00 IST");
    expect(email.textBody).toContain("49 tables, 25,120 rows");
    // HTML-escaped link (the & in the SAS query string)
    expect(email.htmlBody).toContain("x.sql.gz?sv=1&amp;sig=abc");
    expect(email.htmlBody).toContain("Do not forward");
  });

  it("never shows the random token in the file name", () => {
    expect(
      backupDisplayName("db-backups/2026/12/ccshau-db-backup-2026-12-15_0200-IST-0123456789abcdef0123456789abcdef.sql.gz"),
    ).toBe("ccshau-db-backup-2026-12-15_0200-IST.sql.gz");
    expect(emailListOf(["a@example.com", "", 3, null])).toEqual(["a@example.com"]);
  });
});
