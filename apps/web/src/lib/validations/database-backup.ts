import { z } from "zod";

const MAX_RECIPIENTS = 20;

/** "a@x.com, b@y.com; c@z.com" (commas, semicolons, spaces or new lines) → unique, lower-cased list. */
export function parseEmailList(value: unknown): string[] {
  if (typeof value !== "string") return [];
  const seen = new Set<string>();
  for (const part of value.split(/[\s,;]+/)) {
    const email = part.trim().toLowerCase();
    if (email) seen.add(email);
  }
  return [...seen];
}

const emailList = z.preprocess(
  parseEmailList,
  z
    .array(z.string().email({ error: (issue) => `Not a valid email address: ${String(issue.input)}` }))
    .max(MAX_RECIPIENTS, `At most ${MAX_RECIPIENTS} addresses`),
);

export const databaseBackupSettingsSchema = z.object({
  enabled: z.boolean(),
  intervalDays: z.coerce
    .number()
    .int("Whole days only")
    .min(1, "At least 1 day")
    .max(90, "At most 90 days"),
  runHourIst: z.coerce.number().int().min(0).max(23),
  keepLast: z.coerce
    .number()
    .int("Whole number only")
    .min(1, "Keep at least 1 backup")
    .max(100, "At most 100 backups"),
  emailTo: emailList,
  emailCc: emailList,
});
