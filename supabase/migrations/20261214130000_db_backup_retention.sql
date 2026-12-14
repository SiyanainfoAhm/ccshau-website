-- Database backups are stored in a private Azure Storage container.
-- keep_last: how many backup files to keep; older ones are deleted after each backup.
ALTER TABLE public.ccshau_db_backup_settings
  ADD COLUMN IF NOT EXISTS keep_last integer NOT NULL DEFAULT 12
  CHECK (keep_last BETWEEN 1 AND 100);

COMMENT ON COLUMN public.ccshau_db_backup_settings.keep_last IS
  'Number of backup files kept in Azure (ccshau-db-backups container); older files are deleted.';
COMMENT ON COLUMN public.ccshau_db_backup_settings.last_file_name IS
  'Azure blob path of the last backup, e.g. 2026/12/ccshau-db-backup-2026-12-15_0200-IST.sql.gz';
