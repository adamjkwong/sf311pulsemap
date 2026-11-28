const SF_TIME_ZONE = "America/Los_Angeles";

const offsetCache = new Map<string, number>();

const sfOffsetFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: SF_TIME_ZONE,
  timeZoneName: "shortOffset",
  hour: "2-digit",
});

const sfDisplayFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: SF_TIME_ZONE,
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});

const sfTimeOnlyFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: SF_TIME_ZONE,
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});

const sfShortTimeFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: SF_TIME_ZONE,
  hour: "numeric",
  minute: "2-digit",
});

const sfDateOnlyFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: SF_TIME_ZONE,
  month: "short",
  day: "numeric",
  year: "numeric",
});

const sfShortDateFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: SF_TIME_ZONE,
  month: "short",
  day: "numeric",
});

const sfPartsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: SF_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

const relativeTimeFormatter = new Intl.RelativeTimeFormat("en", {
  numeric: "auto",
  style: "long",
});

/**
 * Returns the UTC offset in minutes for San Francisco on a given YYYY-MM-DD date
 * (typically -480 for PST or -420 for PDT), cached per calendar date so parsing
 * 70,000+ DataSF floating timestamps takes <5ms.
 */
function getSfOffsetMinutesForDate(dateKey: string): number {
  const cached = offsetCache.get(dateKey);
  if (cached !== undefined) return cached;

  const year = Number(dateKey.slice(0, 4));
  const month = Number(dateKey.slice(5, 7));
  const day = Number(dateKey.slice(8, 10));
  // Noon UTC is safely away from 2 AM DST transition hours in California
  const probe = new Date(Date.UTC(year, month - 1, day, 20, 0, 0));
  const parts = sfOffsetFormatter.formatToParts(probe);
  const tzPart = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT-8";
  const match = tzPart.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);

  let offsetMinutes = -480;
  if (match) {
    const sign = match[1] === "-" ? -1 : 1;
    const hours = Number(match[2]);
    const mins = match[3] ? Number(match[3]) : 0;
    offsetMinutes = sign * (hours * 60 + mins);
  }

  offsetCache.set(dateKey, offsetMinutes);
  return offsetMinutes;
}

/**
 * Parse a DataSF floating timestamp (wall-clock America/Los_Angeles, e.g.
 * "2026-11-26T23:49:53") into exact UTC epoch milliseconds.
 */
export function parseSfFloatingTimestamp(value: string | null | undefined): number {
  if (!value || value.length < 10) return 0;

  // If the string already carries an explicit Z or offset, trust native Date.parse
  if (value.endsWith("Z") || /[+-]\d{2}:\d{2}$/.test(value)) {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }

  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const hour = value.length >= 13 ? Number(value.slice(11, 13)) : 0;
  const minute = value.length >= 16 ? Number(value.slice(14, 16)) : 0;
  const second = value.length >= 19 ? Number(value.slice(17, 19)) : 0;

  if (!year || !month || !day) return 0;

  const dateKey = value.slice(0, 10);
  const offsetMinutes = getSfOffsetMinutesForDate(dateKey);
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  return wallAsUtc - offsetMinutes * 60_000;
}

export function formatSfDateTime(value: string | number | null | undefined): string {
  if (!value) return "—";
  const ms = typeof value === "number" ? value : parseSfFloatingTimestamp(value);
  if (!ms) return "—";
  return sfDisplayFormatter.format(new Date(ms));
}

/**
 * Formats an exact readable timestamp line: "7:21 PM PST on Nov 27, 2026".
 */
export function formatPostedAtLine(value: string | number | null | undefined): string {
  if (!value) return "—";
  const ms = typeof value === "number" ? value : parseSfFloatingTimestamp(value);
  if (!ms) return "—";
  const date = new Date(ms);
  return `${sfTimeOnlyFormatter.format(date)} on ${sfDateOnlyFormatter.format(date)}`;
}

/**
 * Formats a compact time/date pair for tooltips & live list rows: "7:21 PM · Nov 27".
 */
export function formatCompactTimeDate(value: string | number | null | undefined): string {
  if (!value) return "—";
  const ms = typeof value === "number" ? value : parseSfFloatingTimestamp(value);
  if (!ms) return "—";
  const date = new Date(ms);
  return `${sfShortTimeFormatter.format(date)} · ${sfShortDateFormatter.format(date)}`;
}

export function formatRelativeAge(epochMs: number, nowMs: number = Date.now()): string {
  if (!epochMs) return "unknown time";
  const diffSeconds = Math.round((epochMs - nowMs) / 1000);
  const absSeconds = Math.abs(diffSeconds);

  if (absSeconds < 45) {
    return "just now";
  }
  if (absSeconds < 3600) {
    const mins = Math.max(1, Math.round(absSeconds / 60));
    return relativeTimeFormatter.format(diffSeconds < 0 ? -mins : mins, "minute");
  }
  if (absSeconds < 86_400) {
    const hrs = Math.max(1, Math.round(absSeconds / 3600));
    return relativeTimeFormatter.format(diffSeconds < 0 ? -hrs : hrs, "hour");
  }
  if (absSeconds < 86_400 * 30) {
    return relativeTimeFormatter.format(Math.round(diffSeconds / 86_400), "day");
  }
  if (absSeconds < 86_400 * 365) {
    return relativeTimeFormatter.format(Math.round(diffSeconds / (86_400 * 30)), "month");
  }
  return relativeTimeFormatter.format(Math.round(diffSeconds / (86_400 * 365)), "year");
}

export function formatRelativeSync(isoUtc: string | null | undefined, nowMs = Date.now()): string {
  if (!isoUtc) return "Not yet synced";
  const ms = Date.parse(isoUtc);
  if (Number.isNaN(ms)) return "Unknown";
  return formatRelativeAge(ms, nowMs);
}

/**
 * Format a JS Date as a San Francisco local YYYY-MM-DD string (for date inputs).
 */
export function toSfDateInputValue(date: Date): string {
  const parts = sfPartsFormatter.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
