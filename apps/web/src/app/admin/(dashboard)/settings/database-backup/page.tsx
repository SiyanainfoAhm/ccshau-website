import Link from "next/link";
import { redirect } from "next/navigation";

import { getDatabaseBackupAdminView } from "@/actions/database-backup";
import { DatabaseBackupSettingsPanel } from "@/components/admin/database-backup-settings-panel";
import { requireAdminSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";
/** "Run backup now" finishes in the background within this page's time limit. */
export const maxDuration = 300;

export default async function DatabaseBackupSettingsPage() {
  const session = await requireAdminSession();
  if (!session.roles.some((r) => r.role === "super_admin")) {
    redirect("/admin/settings");
  }

  const view = await getDatabaseBackupAdminView();

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/settings" className="text-sm text-emerald-700 hover:underline">
          ← Settings
        </Link>
        <h1 className="mt-2 font-display text-2xl font-bold text-slate-900">Database backup</h1>
        <p className="text-sm text-slate-500">
          Routine backup script of all ccshau_ tables, data, functions, triggers and policies —
          stored in the website Azure Storage container (db-backups folder).
        </p>
      </div>

      <DatabaseBackupSettingsPanel view={view} />
    </div>
  );
}
