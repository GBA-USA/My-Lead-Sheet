const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/**
 * The run day in the phone's local calendar, shifted by `days`, as `YYYY-MM-DD`.
 * Positive values stay ahead of the run day; negative values stay behind it.
 */
export function todayPlus(days: number, now = new Date()): string {
  const shifted = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, "0")}-${String(shifted.getDate()).padStart(2, "0")}`;
}

/**
 * The short calendar day `gigLine` prints for a `YYYY-MM-DD` date, e.g. `"Sat Nov 21"`, with `, YYYY` when `now` is
 * given and the date is in another year. Read from the date string itself in UTC so it matches `src/gig-plan-model.ts`'s
 * `gigLine` in any time zone.
 */
export function gigDay(date: string, now: Date | null = new Date()): string {
  const day = new Date(`${date}T00:00:00Z`);
  const year = now && day.getUTCFullYear() !== now.getFullYear() ? `, ${day.getUTCFullYear()}` : "";
  return `${DAYS[day.getUTCDay()]} ${MONTHS[day.getUTCMonth()]} ${day.getUTCDate()}${year}`;
}
