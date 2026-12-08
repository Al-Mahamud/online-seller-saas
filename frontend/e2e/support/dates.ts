/**
 * A day as the app counts it, "2026-12-09": the date in Dhaka, `days` before today. The app's
 * days are Dhaka's, so a date taken from UTC (toISOString) is a day early from 00:00 to 06:00 there.
 */
export function dhakaDaysAgo(days: number): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}
