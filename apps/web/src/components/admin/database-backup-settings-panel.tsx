"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import {
  getDatabaseBackupDownloadUrlAction,
  runDatabaseBackupNowAction,
  updateDatabaseBackupSettingsAction,
  type DatabaseBackupAdminView,
} from "@/actions/database-backup";
import { formatIst } from "@/lib/backup/schedule";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

function hourLabel(hour: number): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${String(hour).padStart(2, "0")}:00 (${h12} ${hour < 12 ? "AM" : "PM"})`;
}

function formatSize(bytes: number | null | undefined): string {
  if (!bytes) return "—";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Display name without the random token: the token is what keeps the file's URL
 * unguessable, so it is not shown on screen (screenshots get shared).
 */
function fileNameOf(path: string | null | undefined): string {
  if (!path) return "—";
  return (path.split("/").pop() ?? path).replace(/-[0-9a-f]{32}(?=\.sql\.gz$)/, "");
}

const STATUS_STYLES: Record<string, string> = {
  success: "bg-emerald-50 text-emerald-800",
  failed: "bg-red-50 text-red-700",
  running: "bg-amber-50 text-amber-800",
};

function StatusBadge({ status }: { status: string | null }) {
  if (!status) return <span className="text-slate-400">Never run</span>;
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLES[status] ?? ""}`}>
      {status}
    </span>
  );
}

export function DatabaseBackupSettingsPanel({ view }: { view: DatabaseBackupAdminView }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const { settings } = view;

  function handleSave(formData: FormData) {
    setError(null);
    setNotice(null);
    setFieldErrors({});
    startTransition(async () => {
      const result = await updateDatabaseBackupSettingsAction(formData);
      if (!result.success) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }
      setNotice("Backup settings saved.");
      router.refresh();
    });
  }

  function handleRunNow() {
    if (!confirm("Run a database backup now? The script will be uploaded to Azure Storage.")) {
      return;
    }
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await runDatabaseBackupNowAction();
      if (!result.success) {
        setError(result.error);
        return;
      }
      setNotice("Backup started. It usually takes 1–2 minutes — refresh this page to see the result.");
      router.refresh();
    });
  }

  async function handleDownload(path: string) {
    setError(null);
    setDownloading(path);
    try {
      const result = await getDatabaseBackupDownloadUrlAction(path);
      if (!result.success) {
        setError(result.error);
        return;
      }
      window.location.href = result.data.url;
    } finally {
      setDownloading(null);
    }
  }

  const fieldError = (name: string) =>
    fieldErrors[name]?.length ? (
      <span className="mt-1 block text-xs text-red-700">{fieldErrors[name].join(" ")}</span>
    ) : null;

  const setupProblems = [
    view.setupError,
    !view.storageConfigured &&
      "Azure Storage is not configured (AZURE_STORAGE_CONNECTION_STRING) — backups cannot be stored.",
    !view.cronConfigured && "CRON_SECRET is not set — the scheduled (automatic) backup will not run.",
    !view.emailConfigured &&
      (view.settings?.email_to?.length ?? 0) > 0 &&
      "POWER_AUTOMATE_EMAIL_URL is not set — backups will run, but the email will not be sent.",
    !view.keepLastEditable &&
      view.settings &&
      "Apply migration 20261214130000_db_backup_retention.sql to change how many backups are kept (using 12).",
  ].filter(Boolean) as string[];

  return (
    <div className="space-y-6">
      {setupProblems.length > 0 && (
        <div className="max-w-3xl space-y-1 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-semibold">Setup needed</p>
          {setupProblems.map((problem) => (
            <p key={problem}>{problem}</p>
          ))}
        </div>
      )}

      {error && <p className="max-w-3xl rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {notice && (
        <p className="max-w-3xl rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>
      )}

      {settings && (
        <section className="max-w-3xl rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Status</h2>
              <dl className="mt-3 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-slate-500">Last backup</dt>
                  <dd className="font-medium text-slate-900">
                    {formatIst(settings.last_run_at)} <StatusBadge status={settings.last_status} />
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Next scheduled backup</dt>
                  <dd className="font-medium text-slate-900">
                    {settings.enabled ? formatIst(settings.next_run_at) : "Turned off"}
                  </dd>
                </div>
                {settings.last_message && (
                  <div className="sm:col-span-2">
                    <dt className="text-slate-500">Result</dt>
                    <dd className="text-slate-800">{settings.last_message}</dd>
                  </div>
                )}
                <div className="sm:col-span-2">
                  <dt className="text-slate-500">Stored in</dt>
                  <dd className="text-slate-800">
                    Azure Storage <span className="font-medium">{view.storageAccount ?? "—"}</span> → container{" "}
                    <span className="font-medium">{view.container}</span>, folder{" "}
                    <span className="font-medium">db-backups/</span> · keeping the last{" "}
                    {view.keepLast} backups
                  </dd>
                </div>
              </dl>
            </div>
            <button
              type="button"
              onClick={handleRunNow}
              disabled={isPending || settings.last_status === "running" || !view.storageConfigured}
              className="rounded-lg border border-ccshau-chrome-900 px-4 py-2 text-sm font-semibold text-ccshau-chrome-900 hover:bg-emerald-50 disabled:opacity-50"
            >
              {settings.last_status === "running" ? "Backup running…" : "Run backup now"}
            </button>
          </div>
        </section>
      )}

      <section className="max-w-3xl rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">Backup files</h2>
        <p className="mt-1 text-sm text-slate-500">
          Full database script (schema + all data), gzipped. Each file has a random, unguessable
          link. Do not share download links.
        </p>
        {view.backupsError && (
          <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{view.backupsError}</p>
        )}
        {view.backups.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">No backup files yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-4">File</th>
                  <th className="py-2 pr-4">Size</th>
                  <th className="py-2 pr-4">Uploaded</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {view.backups.map((backup) => (
                  <tr key={backup.path}>
                    <td className="py-2 pr-4 font-medium text-slate-800">{fileNameOf(backup.path)}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">{formatSize(backup.sizeBytes)}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">{formatIst(backup.lastModified)}</td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => void handleDownload(backup.path)}
                        disabled={downloading !== null}
                        className="font-medium text-emerald-700 hover:underline disabled:opacity-50"
                      >
                        {downloading === backup.path ? "Preparing…" : "Download"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {settings && (
        <form
          // onSubmit (not `action`): React resets a form after a form action, which put
          // the old saved values back on screen (e.g. the time) before the refresh arrived.
          // The key remounts the form with the newly saved values after router.refresh().
          key={settings.updated_at}
          onSubmit={(event) => {
            event.preventDefault();
            handleSave(new FormData(event.currentTarget));
          }}
          className="max-w-3xl space-y-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Schedule and email</h2>
            <p className="mt-1 text-sm text-slate-500">
              The server checks every hour and runs the backup when it is due.
            </p>
          </div>

          <label className="flex items-center gap-3 text-sm">
            <input type="checkbox" name="enabled" defaultChecked={settings.enabled} className="h-4 w-4" />
            <span className="font-medium text-slate-700">Run scheduled backups automatically</span>
          </label>

          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Repeat every (days)</span>
              <input
                name="intervalDays"
                type="number"
                min={1}
                max={90}
                required
                defaultValue={settings.interval_days}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
              <span className="mt-1 block text-xs text-slate-500">7 = weekly</span>
              {fieldError("intervalDays")}
            </label>
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Time (IST)</span>
              <select
                name="runHourIst"
                defaultValue={settings.run_hour_ist}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              >
                {HOURS.map((hour) => (
                  <option key={hour} value={hour}>
                    {hourLabel(hour)}
                  </option>
                ))}
              </select>
              {fieldError("runHourIst")}
            </label>
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Keep last (backups)</span>
              <input
                name="keepLast"
                type="number"
                min={1}
                max={100}
                required
                disabled={!view.keepLastEditable}
                defaultValue={view.keepLast}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 disabled:bg-slate-100"
              />
              <span className="mt-1 block text-xs text-slate-500">Older files are deleted</span>
              {fieldError("keepLast")}
            </label>
          </div>

          <div className="space-y-4 border-t border-slate-100 pt-5">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Email after each backup</h3>
              <p className="mt-1 text-sm text-slate-500">
                After a successful backup, an email with a download link (valid for {view.emailLinkDays} days) is
                sent to these addresses. Separate several addresses with commas. Leave To empty to send no email.
              </p>
            </div>
            <label className="block text-sm">
              <span className="font-medium text-slate-700">To</span>
              <input
                name="emailTo"
                type="text"
                defaultValue={(settings.email_to ?? []).join(", ")}
                placeholder="name@example.com, other@example.com"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
              {fieldError("emailTo")}
            </label>
            <label className="block text-sm">
              <span className="font-medium text-slate-700">CC</span>
              <input
                name="emailCc"
                type="text"
                defaultValue={(settings.email_cc ?? []).join(", ")}
                placeholder="optional"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
              {fieldError("emailCc")}
            </label>
          </div>

          <button
            type="submit"
            disabled={isPending}
            className="rounded-lg bg-ccshau-chrome-900 px-4 py-2 text-sm font-semibold text-white hover:bg-ccshau-chrome-800 disabled:opacity-50"
          >
            {isPending ? "Saving…" : "Save settings"}
          </button>
        </form>
      )}

      <section className="max-w-3xl rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">Recent runs</h2>
        {view.runs.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">No backups yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Started</th>
                  <th className="py-2 pr-4">Trigger</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {view.runs.map((run) => (
                  <tr key={run.id} className="align-top">
                    <td className="py-2 pr-4 whitespace-nowrap">{formatIst(run.started_at)}</td>
                    <td className="py-2 pr-4 capitalize">{run.trigger_type}</td>
                    <td className="py-2 pr-4">
                      <StatusBadge status={run.status} />
                    </td>
                    <td className="py-2 text-slate-600">{run.message ? withoutRowCount(run.message) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/** Older runs stored "…49 tables, 25,107 rows, 43.4 MB…"; the row count is no longer shown. */
function withoutRowCount(message: string): string {
  return message.replace(/(\d+ tables), [\d,]+ rows,/, "$1,");
}
