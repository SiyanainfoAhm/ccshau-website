import { NextResponse } from "next/server";

import { claimScheduledBackup, runDatabaseBackup } from "@/lib/backup/database-backup";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Hourly Vercel cron (see vercel.json). Runs the database backup only when the
 * schedule in Admin → Settings → Database backup says it is due.
 * Vercel sends `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }

  try {
    const settings = await claimScheduledBackup(admin, new Date());
    if (!settings) {
      return NextResponse.json({ ok: true, ran: false, reason: "Not due" });
    }

    const result = await runDatabaseBackup(admin, {
      trigger: "schedule",
      triggeredBy: null,
      settings,
    });
    return NextResponse.json({ ok: result.ok, ran: true, message: result.message }, {
      status: result.ok ? 200 : 500,
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Backup cron failed" },
      { status: 500 },
    );
  }
}
