/** Dates and times in India (UTC+5:30 all year), whatever the computer's own time zone. It has no imports, because the API and the web app use different Zod versions. */
const IST_OFFSET_MS = 330 * 60_000;

/** The calendar day in India, as YYYY-MM-DD. */
export const istDay = (at: Date): string => new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

/** The moment of a day (YYYY-MM-DD) and time (HH:MM) in India, or null when they are not real. */
export const istInstant = (day: string, time: string): Date | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const at = new Date(`${day}T${time}:00+05:30`);
  return Number.isNaN(at.getTime()) || istDay(at) !== day ? null : at;
};

/** The only rule for when a reminder may be set: today or later, and today only at a time still to come. */
export function reminderTimeError(day: string, time: string, now = new Date()): { field: "date" | "time"; message: string } | null {
  if (!istInstant(day, "00:00")) return { field: "date", message: "Choose a date." };
  if (day < istDay(now)) return { field: "date", message: "This date has passed. Choose today or a later date." };
  const at = istInstant(day, time);
  if (!at) return { field: "time", message: "Choose a time." };
  return at <= now ? { field: "time", message: "This time has passed. Choose a later time." } : null;
}
