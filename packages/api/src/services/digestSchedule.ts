/**
 * Schedule helpers shared by every periodic digest (social analytics,
 * notifications): wall-clock parts in a time zone and "is a digest due now".
 */
const DAY = 86_400_000;

export interface DigestSchedule {
    enabled: boolean;
    frequency: 'daily' | 'weekly' | 'monthly';
    /** 0 = Sunday … 6 = Saturday. */
    weekday: number;
    /** 1–28. */
    monthDay: number;
    /** Local hour 0–23. */
    hour: number;
    timezone: string;
}

export function addDays(day: string, n: number,): string {
    return new Date(Date.parse(`${day}T00:00:00Z`,) + n * DAY,).toISOString().slice(0, 10,);
}

/** Wall-clock parts of `now` in `timeZone`. */
export function localParts(now: Date, timeZone: string,): { date: string; hour: number; weekday: number; day: number; } {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
        timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short',
    },).formatToParts(now,).map((p,) => [p.type, p.value,]),);
    const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat',];
    return {
        date: `${parts.year}-${parts.month}-${parts.day}`,
        hour: Number(parts.hour,) % 24,
        weekday: weekdays.indexOf(parts.weekday,),
        day: Number(parts.day,),
    };
}

/**
 * Is a scheduled digest due at `now`? Due from the configured hour onwards on
 * the matching day (so a cron that missed the exact hour still catches up the
 * same day); the slot key makes it once per day.
 */
export function dueSlot(d: DigestSchedule, now: Date,): { key: string; localDate: string; } | null {
    if (!d.enabled) return null;
    const p = localParts(now, d.timezone,);
    if (p.hour < d.hour) return null;
    if (d.frequency === 'weekly' && p.weekday !== d.weekday) return null;
    if (d.frequency === 'monthly' && p.day !== d.monthDay) return null;
    return { key: `${d.frequency}:${p.date}`, localDate: p.date, };
}

/** The length of one period of a frequency, in days (monthly = 30). */
export function frequencyDays(f: DigestSchedule['frequency'],): number {
    return f === 'daily' ? 1 : f === 'weekly' ? 7 : 30;
}
