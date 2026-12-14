import { z } from "zod";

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
});
