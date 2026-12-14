# Routine database backup → Azure Blob Storage

Every N days (default **7**, at **02:00 IST**) the website generates **one SQL script** containing every
`ccshau_` database object (schema + all data), gzips it and uploads it to the website's Azure Blob Storage
container (`NEXT_PUBLIC_AZURE_STORAGE_CONTAINER`, today `ccshaucontainer` in account `ccshau`), in the folder
**`db-backups/`**. The newest N backups are kept (default **12**) and older ones are deleted automatically.

> **Security note.** `ccshaucontainer` is public at blob level: anyone with a file's exact URL can download
> it. Directory listing is not public. Every backup file name therefore ends in a random 128-bit token, so the
> URL cannot be guessed. The token is hidden in the admin screen. **Never share a backup's URL**, because it
> contains the whole database. To make backups fully private later, point `getBackupContainerName()` in
> `apps/web/src/lib/backup/azure-store.ts` at a private container.
>
> **The 30-day link expiry is only enforced in a private container.** In `ccshaucontainer` an expired link
> is refused (HTTP 403), but the same URL without its `?sv=…` part still works while the file exists. There
> the file is removed by "keep last N" instead. For a real expiry, set `AZURE_BACKUP_CONTAINER` to a private
> container in Vercel, for example `ccshau-db-backups`, which already exists in account `ccshau`. No code
> change is needed.

A **super admin** manages it in **Admin → Settings → Database backup**:

* schedule (on/off, every N days, hour in IST) and how many backups to keep
* **Run backup now**
* the list of backup files with a **Download** button (a 15-minute read-only link)
* **Email after each backup**: To and CC addresses
* recent run history

After every **successful** backup, an email goes to the To/CC addresses with the backup details and a
**download link valid for 30 days**. It is sent through the existing Power Automate email flow
(`POWER_AUTOMATE_EMAIL_URL`, the same flow as password reset emails). Leave **To** empty to send no email. If
the email fails, the backup still counts as successful, and the run message says "Email NOT sent: …".

## What the script contains

| Included | Not included |
|---|---|
| `ccshau_` enum types, sequences, tables, column defaults, comments | Storage **files** (images/PDFs in Azure `ccshaucontainer` / Supabase Storage) |
| `ccshau_` functions (+ trigger functions used on `ccshau_` tables), function grants | Supabase Auth users (`auth.users`): Supabase's own daily backups cover these |
| **All rows** of every `ccshau_` table | Non-`ccshau` objects |
| Primary/unique/check/foreign keys, indexes, triggers | |
| RLS enable/force, policies (incl. `ccshau_` storage policies), table grants | |
| `ccshau-*` storage bucket definitions, `ccshau-*` pg_cron jobs | |

Foreign keys to `auth.users` are restored `NOT VALID`, so a restore does not fail when login records are missing.

File name: `db-backups/YYYY/MM/ccshau-db-backup-YYYY-MM-DD_HHMM-IST-<32 hex token>.sql.gz`. Current size (Dec 2026):
**about 43 MB gzipped (207 MB SQL)**, 49 tables, about 25,000 rows.

## Restore

1. Download the file from **Admin → Settings → Database backup → Backup files → Download**.
2. Unzip it and run it as `postgres` against an **empty** Supabase project (or a scratch PostgreSQL 15+ database):

```bash
gunzip ccshau-db-backup-YYYY-MM-DD_HHMM-IST-<token>.sql.gz
psql "<connection string>" --single-transaction -v ON_ERROR_STOP=1 -f ccshau-db-backup-YYYY-MM-DD_HHMM-IST-<token>.sql
```

`--single-transaction` means a failed restore leaves nothing behind. The connection string is in Supabase
→ Project Settings → Database (use the direct/session connection, not the transaction pooler).

How it was verified:

* Locally on PostgreSQL 15, a generated script restored into an empty database gave identical data checksums
  for every table. Its `pg_dump --schema-only` was identical too, apart from the intended `NOT VALID` keys.
* A full production run on 14 Dec 2026 was uploaded, downloaded with a SAS link and passed `gzip -t`.

## How it works

```
Vercel cron (hourly) ──► /api/cron/database-backup ──► due? (next_run_at)  ── no ─► "Not due"
                                   │ yes (claim: status → running, next_run_at moved forward)
                                   ▼
        ccshau_backup_schema_script()  +  ccshau_backup_table_data() per table (100 rows/page)
                                   │  streamed through gzip
                                   ▼
        Azure Blob Storage  ccshaucontainer / db-backups/  ──► prune to "keep last N"
                                   │
                                   ▼
        ccshau_db_backup_runs + ccshau_db_backup_settings (status, file, size, message)
```

* **Code:**
  * `apps/web/src/lib/backup/`: script builder, Azure store, schedule maths
  * `apps/web/src/actions/database-backup.ts`
  * `apps/web/src/app/api/cron/database-backup/route.ts`
  * `apps/web/src/components/admin/database-backup-settings-panel.tsx`
  * `apps/web/vercel.json` (`crons`)
* **Database:**
  * `supabase/migrations/20261214120000_db_backup_automation.sql`: settings and run history tables, plus the
    generator functions. Only `service_role` can execute them.
  * `supabase/migrations/20261214130000_db_backup_retention.sql`: the `keep_last` column.
* **Security:**
  * Unguessable file names (random 128-bit token). Anonymous listing of the container is disabled by Azure.
  * Admin downloads use a read-only SAS link that expires after 15 minutes. If the connection string has no
    account key, the plain blob URL is used instead. Each download is written to the audit log.
  * Only super admins can see the page.
* **Overlap protection:** an atomic claim on the settings row stops two runs from starting together. A run
  stuck on `running` for more than 20 minutes can be claimed again.

## One-time setup

### 1. Apply the migrations
Apply both migrations above to the production project, using the Supabase CLI `supabase db push` or the SQL
Editor. Until the retention migration is applied, the "keep last" field is disabled and 12 is used.

### 2. Vercel environment variables (Production)

| Key | Type | Value |
|---|---|---|
| `AZURE_STORAGE_CONNECTION_STRING` | Secret | already set; used by uploads and backups (must contain `AccountKey=`) |
| `NEXT_PUBLIC_AZURE_STORAGE_CONTAINER` | Plain | already set (`ccshaucontainer`); backups go to its `db-backups/` folder |
| `CRON_SECRET` | Sensitive | **new**: a long random string; Vercel sends it to the cron route automatically |
| `POWER_AUTOMATE_EMAIL_URL` | Secret | already set; the backup email uses the same flow as password reset |
| `AZURE_BACKUP_CONTAINER` | optional | a private container for backups, so the 30-day link really expires |

#### Power Automate email flow: map CC once
The backup email sends the same fields as the password reset email (`to`, `subject`, `message` / `htmlBody`),
plus **`cc`** and `templateType: "database_backup"`. Several addresses are separated by `;`. In the flow's
**Send an email (V2)** action, open *Show advanced options* and set **CC** = `triggerBody()?['cc']`. If the
flow has a *Switch* on `templateType`, add a `database_backup` case, or let it fall through to the default
"send" branch.

Redeploy after adding `CRON_SECRET`. The cron (`30 * * * *`: every hour at minute 30 UTC, which is minute 00 IST) is defined in `apps/web/vercel.json`. After the
deploy, check that it is listed under **Vercel → Project → Settings → Cron Jobs**.

### 3. Configure and test
1. In **Admin → Settings → Database backup**, set the interval, hour and number of backups to keep, then Save.
2. Click **Run backup now**. Wait 1–2 minutes and refresh. The status should be **success**, the file should
   appear under **Backup files**, and **Download** should give a `.sql.gz` file.

## Changing the schedule
When you save the settings, **Next scheduled backup** is recalculated as last backup day + interval, at the
chosen IST hour. If that time has already passed, the next occurrence of that hour is used.

To pause, untick **Run scheduled backups automatically**. **Run backup now** still works while paused.

## Run time and limits
Each run message shows how long it took to generate and to upload, for example `Generated in 40 s, uploaded in
12 s`. The same line is written to the Vercel function log as `[database-backup] …`. The function limit is
300 s (`maxDuration`).

* Generation takes about 35–40 s at today's size.
* A test from a local office connection took about 6 minutes, almost all of it the upload. From Vercel to Azure
  the upload should be much faster.
* If the total ever gets close to 300 s, check the two timings first. A large data growth would be the next
  thing to address, for example by uploading in blocks while generating.

## Troubleshooting

| Symptom | Fix |
|---|---|
| "Azure Storage is not configured" | `AZURE_STORAGE_CONNECTION_STRING` is missing in Vercel. Add it and redeploy. |
| Status **failed**, "Schema export failed" / "Data export failed for …" | The migration is missing or a database function errored. Read the message and the Vercel function log. |
| Scheduled run never happens | `CRON_SECRET` is missing, or the cron is not listed in Vercel → Cron Jobs (redeploy). |
| Status stuck on **running** | The run probably hit the 300 s limit. It can be claimed again after 20 minutes. Check the function log and the timings above. |
| Download link says "AuthenticationFailed" | The link expired after 15 minutes. Click **Download** again. |
