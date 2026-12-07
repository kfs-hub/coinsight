/**
 * CoinSight — Indian Bank Statement Date Normalizer
 *
 * Returns 'YYYY-MM-DD' or null (NEVER fabricates today's date on invalid input).
 * Supports Indian DD/MM/YYYY, DD-MM-YYYY, DD MMM YYYY, timestamps, Excel serials,
 * local-timezone Date objects, and statement-period disambiguation.
 */

const MONTH_MAP = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12
};

function isValidCalendarDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1970 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function formatYMD(year, month, day) {
  if (!isValidCalendarDate(year, month, day)) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function expandShortYear(y) {
  return y >= 50 ? 1900 + y : 2000 + y;
}

/**
 * Strips trailing timestamps (e.g. "15/01/2025 14:32:10", "05-Oct-2024 09:15 AM").
 */
function stripTimeSuffix(str) {
  return str
    .replace(/\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?$/i, '')
    .replace(/T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i, '')
    .trim();
}

/**
 * Resolves ambiguous numeric p1/p2 using statementPeriod if provided, else prefers DMY (Indian standard).
 */
function resolveNumericDayMonth(p1, p2, year, { statementPeriod = null, preferDMY = true } = {}) {
  const dmyCandidate = formatYMD(year, p2, p1);
  const mdyCandidate = formatYMD(year, p1, p2);

  if (dmyCandidate && !mdyCandidate) return dmyCandidate;
  if (mdyCandidate && !dmyCandidate) return mdyCandidate;
  if (!dmyCandidate && !mdyCandidate) return null;

  if (statementPeriod && statementPeriod.startDate && statementPeriod.endDate) {
    const inDmy = dmyCandidate >= statementPeriod.startDate && dmyCandidate <= statementPeriod.endDate;
    const inMdy = mdyCandidate >= statementPeriod.startDate && mdyCandidate <= statementPeriod.endDate;
    if (inDmy && !inMdy) return dmyCandidate;
    if (inMdy && !inDmy) return mdyCandidate;
  }

  return preferDMY ? dmyCandidate : mdyCandidate;
}

/**
 * Normalizes a raw date value into 'YYYY-MM-DD', or returns null if invalid.
 */
export function normalizeDate(raw, opts = {}) {
  if (raw === null || raw === undefined) return null;

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    // Use local calendar parts so IST midnight Dates don't shift to previous day
    return formatYMD(raw.getFullYear(), raw.getMonth() + 1, raw.getDate());
  }

  let str = String(raw).trim();
  if (!str) return null;
  str = stripTimeSuffix(str);

  // YYYY-MM-DD or YYYY/MM/DD
  const ymd = str.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
  if (ymd) {
    return formatYMD(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));
  }

  // DD Mon YYYY / DD-Mon-YYYY / DD-Mon-YY / DD Mon, YYYY
  const dMonY = str.match(/^(\d{1,2})[\s\-/.]+([A-Za-z]{3,9}),?[\s\-/.]+(\d{2,4})$/);
  if (dMonY) {
    const day = Number(dMonY[1]);
    const monStr = dMonY[2].toLowerCase();
    const month = MONTH_MAP[monStr] || MONTH_MAP[monStr.slice(0, 3)];
    let year = Number(dMonY[3]);
    if (year < 100) year = expandShortYear(year);
    if (month) return formatYMD(year, month, day);
  }

  // Mon DD, YYYY / Mon DD YYYY (e.g. "Oct 05, 2026")
  const monDY = str.match(/^([A-Za-z]{3,9})[\s\-/.]+(\d{1,2}),?[\s\-/.]+(\d{2,4})$/);
  if (monDY) {
    const monStr = monDY[1].toLowerCase();
    const month = MONTH_MAP[monStr] || MONTH_MAP[monStr.slice(0, 3)];
    const day = Number(monDY[2]);
    let year = Number(monDY[3]);
    if (year < 100) year = expandShortYear(year);
    if (month) return formatYMD(year, month, day);
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmy = str.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (dmy) {
    return resolveNumericDayMonth(Number(dmy[1]), Number(dmy[2]), Number(dmy[3]), opts);
  }

  // DD/MM/YY or DD-MM-YY
  const dmyShort = str.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2})$/);
  if (dmyShort) {
    return resolveNumericDayMonth(Number(dmyShort[1]), Number(dmyShort[2]), expandShortYear(Number(dmyShort[3])), opts);
  }

  // Excel serial number (1970..2091 range)
  if (/^\d{5}(?:\.\d+)?$/.test(str)) {
    const num = Number(str);
    if (num > 25569 && num < 70000) {
      const utcMs = Math.round((num - 25569) * 86400000);
      const d = new Date(utcMs);
      if (!Number.isNaN(d.getTime())) {
        return formatYMD(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
      }
    }
  }

  return null;
}

/**
 * Detects an incomplete wrapped date prefix like "05 Jan" or "05/01/" (year on next line).
 */
export function isWrappedDatePrefix(str) {
  const s = String(str || '').trim();
  return (
    /^\d{1,2}[\s\-/.]+[A-Za-z]{3,9}$/i.test(s) ||
    /^\d{1,2}[\/\-.]\d{1,2}[\/\-.]?$/.test(s)
  );
}

export function isWrappedYearSuffix(str) {
  return /^(?:19|20)\d{2}$/.test(String(str || '').trim());
}

/**
 * Extracts all dates found inside a string (for statement period detection).
 */
export function extractDatesFromText(text) {
  const matches = String(text || '').match(
    /\b(?:\d{4}[\/\-.]\d{1,2}[\/\-.]\d{1,2}|\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|\d{1,2}[\s\-/.]+[A-Za-z]{3,9},?[\s\-/.]+\d{2,4})\b/g
  ) || [];
  return matches.map(m => normalizeDate(m)).filter(Boolean);
}
