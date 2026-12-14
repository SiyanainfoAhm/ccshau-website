import "server-only";

import { BlobSASPermissions } from "@azure/storage-blob";

import { getBlobServiceClient, isAzureStorageConfigured } from "@/lib/storage/azure";
import { STORAGE_BUCKETS } from "@/lib/storage/config";

/**
 * Backups live in the site's Azure container (NEXT_PUBLIC_AZURE_STORAGE_CONTAINER),
 * in their own folder, unless AZURE_BACKUP_CONTAINER names another (private)
 * container. The site container allows anonymous reads of a blob whose exact URL
 * is known, so every backup file name ends in a random 128-bit token (see
 * backupBlobPath) and the URL cannot be guessed. Blob listing is not anonymous.
 */
export const BACKUP_FOLDER = "db-backups";

/** How long the link in the backup email works. */
export const BACKUP_EMAIL_LINK_DAYS = 30;

export function getBackupContainerName(): string {
  return process.env.AZURE_BACKUP_CONTAINER?.trim() || STORAGE_BUCKETS.public;
}

/** True when backups go to their own container (expected to be private). */
export function usesSeparateBackupContainer(): boolean {
  return Boolean(process.env.AZURE_BACKUP_CONTAINER?.trim());
}

export function getBackupStorageAccountName(): string | null {
  const fromKey = process.env.AZURE_STORAGE_ACCOUNT_NAME?.trim();
  if (fromKey) return fromKey;
  const match = process.env.AZURE_STORAGE_CONNECTION_STRING?.match(/AccountName=([^;]+)/i);
  return match?.[1] ?? null;
}

export function isBackupStorageConfigured(): boolean {
  return isAzureStorageConfigured();
}

/**
 * Only files written by the backup job are listed, pruned or downloaded:
 * db-backups/YYYY/MM/ccshau-db-backup-YYYY-MM-DD_HHMM-IST-<32 hex>.sql.gz
 */
export const BACKUP_BLOB_PATTERN =
  /^db-backups\/[0-9]{4}\/[0-9]{2}\/ccshau-db-backup-[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{4}-IST-[0-9a-f]{32}\.sql\.gz$/;

export interface StoredBackup {
  path: string;
  sizeBytes: number;
  lastModified: string | null;
}

function backupContainer() {
  return getBlobServiceClient().getContainerClient(getBackupContainerName());
}

export async function uploadBackupBlob(
  path: string,
  data: Buffer,
  metadata: Record<string, string>,
): Promise<void> {
  if (!BACKUP_BLOB_PATTERN.test(path)) throw new Error("Invalid backup file path.");
  await backupContainer().getBlockBlobClient(path).uploadData(data, {
    blobHTTPHeaders: {
      blobContentType: "application/gzip",
      blobContentDisposition: `attachment; filename="${path.split("/").pop()}"`,
      blobCacheControl: "private, no-store",
    },
    metadata,
  });
}

/** Newest first. */
export async function listBackupBlobs(): Promise<StoredBackup[]> {
  const items: StoredBackup[] = [];
  for await (const blob of backupContainer().listBlobsFlat({ prefix: `${BACKUP_FOLDER}/` })) {
    if (!BACKUP_BLOB_PATTERN.test(blob.name)) continue;
    items.push({
      path: blob.name,
      sizeBytes: blob.properties.contentLength ?? 0,
      lastModified: blob.properties.lastModified?.toISOString() ?? null,
    });
  }
  return sortBackupsNewestFirst(items);
}

/** File names start with the IST timestamp, so name order == age order. */
export function sortBackupsNewestFirst(items: StoredBackup[]): StoredBackup[] {
  const fileName = (path: string) => path.split("/").pop() ?? path;
  return [...items].sort((a, b) => fileName(b.path).localeCompare(fileName(a.path)));
}

/** Paths to delete so only the newest `keepLast` backups remain. */
export function backupsToPrune(items: StoredBackup[], keepLast: number): string[] {
  return sortBackupsNewestFirst(items)
    .slice(Math.max(1, keepLast))
    .map((item) => item.path);
}

export async function pruneOldBackups(keepLast: number): Promise<string[]> {
  const stale = backupsToPrune(await listBackupBlobs(), keepLast);
  if (stale.length === 0) return [];
  const container = backupContainer();
  for (const path of stale) {
    await container.deleteBlob(path, { deleteSnapshots: "include" }).catch(() => undefined);
  }
  return stale;
}

/**
 * Read-only SAS link for one backup file that stops working at `expiresOn`.
 * Needs an account key (AccountKey= in the connection string); without one the
 * plain blob URL is returned.
 *
 * The expiry is only enforced when the container is private. In the public site
 * container the same URL without its "?sv=…" part keeps working while the file
 * exists: there the file is removed by "keep last N", not by the link expiry.
 */
export async function createBackupLink(
  path: string,
  expiresOn: Date,
  options: { checkExists?: boolean } = {},
): Promise<string> {
  if (!BACKUP_BLOB_PATTERN.test(path)) throw new Error("Not a backup file.");
  const blob = backupContainer().getBlobClient(path);
  if (options.checkExists !== false && !(await blob.exists())) throw new Error("Backup file not found.");
  try {
    return await blob.generateSasUrl({
      permissions: BlobSASPermissions.parse("r"),
      startsOn: new Date(Date.now() - 5 * 60 * 1000),
      expiresOn,
      contentDisposition: `attachment; filename="${path.split("/").pop()}"`,
    });
  } catch {
    return blob.url;
  }
}

/** Short download link for the admin page (default 15 minutes). */
export async function createBackupDownloadUrl(path: string, minutes = 15): Promise<string> {
  return createBackupLink(path, new Date(Date.now() + minutes * 60 * 1000));
}
