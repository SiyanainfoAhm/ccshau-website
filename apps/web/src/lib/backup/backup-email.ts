/** Builds the "database backup ready" email (sent through the Power Automate email flow). */

export interface BackupEmailInput {
  /** File name shown to readers (no random token). */
  fileName: string;
  downloadUrl: string;
  expiresAt: Date;
  generatedAt: Date;
  sizeLabel: string;
  rawSizeLabel: string;
  tableCount: number;
  rowCount: number;
  trigger: "schedule" | "manual";
  adminPageUrl: string | null;
}

export interface BackupEmail {
  subject: string;
  htmlBody: string;
  textBody: string;
}

const IST_OFFSET_MS = 330 * 60 * 1000;

/** e.g. "15 Dec 2026, 02:00 IST" */
export function formatIstDateTime(date: Date): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${ist.getUTCDate()} ${months[ist.getUTCMonth()]} ${ist.getUTCFullYear()}, ${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())} IST`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildBackupEmail(input: BackupEmailInput): BackupEmail {
  const when = formatIstDateTime(input.generatedAt);
  const expires = formatIstDateTime(input.expiresAt);
  const rows = input.rowCount.toLocaleString("en-IN");
  const kind = input.trigger === "schedule" ? "Scheduled" : "Manual";
  const subject = `CCSHAU website database backup — ${when} (${input.sizeLabel})`;

  const details: Array<[string, string]> = [
    ["Backup", `${kind}, ${when}`],
    ["File", input.fileName],
    ["Size", `${input.sizeLabel} (gzip of ${input.rawSizeLabel} SQL)`],
    ["Contents", `${input.tableCount} tables, ${rows} rows — schema, functions, policies and all data`],
    ["Link expires", expires],
  ];

  const textBody = [
    "Hello,",
    "",
    "The CCSHAU website database backup completed successfully.",
    "",
    ...details.map(([k, v]) => `${k}: ${v}`),
    "",
    "Download (link expires on " + expires + "):",
    input.downloadUrl,
    "",
    "This file contains the whole website database. Do not forward this email or the link.",
    "To restore: gunzip the file, then run it with psql against an empty Supabase project.",
    ...(input.adminPageUrl ? ["", `Backup settings: ${input.adminPageUrl}`] : []),
    "",
    "— CCSHAU Website CMS (automatic email)",
  ].join("\n");

  const link = escapeHtml(input.downloadUrl);
  const detailRows = details
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px 6px 0;font-size:13px;color:#64748b;white-space:nowrap;vertical-align:top;">${escapeHtml(k)}</td>` +
        `<td style="padding:6px 0;font-size:13px;color:#1e293b;">${escapeHtml(v)}</td></tr>`,
    )
    .join("");
  const settingsLine = input.adminPageUrl
    ? `<p style="margin:0 0 8px;font-size:12px;color:#64748b;">Change the schedule or recipients in <a href="${escapeHtml(input.adminPageUrl)}" style="color:#0b3d2e;">Admin → Settings → Database backup</a>.</p>`
    : "";

  const htmlBody = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /></head>
<body style="margin:0;padding:0;background:#f1f5f4;font-family:Segoe UI,Tahoma,Geneva,Verdana,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f4;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #d8e5df;">
        <tr><td style="background:#0b3d2e;padding:20px 28px;">
          <p style="margin:0;font-size:20px;font-weight:700;color:#ffffff;">CCSHAU CMS</p>
          <p style="margin:6px 0 0;font-size:13px;color:#c5ddd2;">Database backup completed</p>
        </td></tr>
        <tr><td style="padding:28px;">
          <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#334155;">The CCSHAU website database backup completed successfully.</p>
          <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 22px;">${detailRows}</table>
          <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 18px;"><tr>
            <td align="center" bgcolor="#0b3d2e" style="border-radius:8px;">
              <a href="${link}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px;background:#0b3d2e;">Download backup</a>
            </td>
          </tr></table>
          <p style="margin:0 0 8px;font-size:12px;color:#64748b;">The link expires on ${escapeHtml(expires)}. If the button does not work, copy this link:</p>
          <p style="margin:0 0 20px;font-size:12px;line-height:1.5;word-break:break-all;"><a href="${link}" style="color:#0b3d2e;">${link}</a></p>
          <p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#b91c1c;font-weight:600;">This file contains the whole website database. Do not forward this email or the link.</p>
          <p style="margin:0 0 8px;font-size:12px;color:#64748b;">To restore: gunzip the file, then run it with psql against an empty Supabase project.</p>
          ${settingsLine}
        </td></tr>
        <tr><td style="padding:14px 28px 20px;border-top:1px solid #e2e8f0;">
          <p style="margin:0;font-size:12px;color:#94a3b8;">— CCSHAU Website CMS (automatic email)</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject, htmlBody, textBody };
}
