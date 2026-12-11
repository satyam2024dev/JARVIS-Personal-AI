/**
 * Validates an IANA timezone string cleanly using Intl.DateTimeFormat.
 */
export function isValidTimezone(tz) {
  if (typeof tz !== 'string' || !tz.trim()) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz.trim() }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function resolveTimezone(tz) {
  const fallback = process.env.DEFAULT_TIMEZONE || 'Asia/Kolkata';
  if (isValidTimezone(tz)) return tz.trim();
  return isValidTimezone(fallback) ? fallback : 'UTC';
}

/**
 * Extracts wall-clock parts { year, month, day, hour, minute, second, dayOfWeek }
 * of a UTC Date in the target IANA timezone.
 */
export function getZonedParts(date = new Date(), timeZone = 'Asia/Kolkata') {
  const safeTz = resolveTimezone(timeZone);
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(date);
  const map = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }

  const weekdayIndexMap = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour) % 24,
    minute: Number(map.minute),
    second: Number(map.second),
    dayOfWeek: weekdayIndexMap[map.weekday] ?? date.getUTCDay(),
  };
}

/**
 * Formats a Date as YYYY-MM-DD in the specified timezone.
 */
export function getDateKeyInTimezone(date = new Date(), timeZone = 'Asia/Kolkata') {
  const parts = getZonedParts(date, timeZone);
  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

/**
 * Converts wall-clock date/time in an IANA timezone to the exact UTC Date,
 * accurately adjusting for timezone offsets and Daylight Saving Time transitions.
 */
export function zonedWallTimeToUtc(
  { year, month, day, hour = 0, minute = 0, second = 0 },
  timeZone = 'Asia/Kolkata'
) {
  const safeTz = resolveTimezone(timeZone);
  // First guess: treat wall-clock components as UTC
  let guessMs = Date.UTC(year, month - 1, day, hour, minute, second, 0);

  // Two-pass fixed-point iteration handles DST jumps cleanly
  for (let pass = 0; pass < 2; pass += 1) {
    const actual = getZonedParts(new Date(guessMs), safeTz);
    const actualAsUtcMs = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second,
      0
    );
    const targetAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, second, 0);
    const diffMs = targetAsUtcMs - actualAsUtcMs;
    if (diffMs === 0) break;
    guessMs += diffMs;
  }

  return new Date(guessMs);
}

/**
 * Adds calendar days in the target timezone while preserving the same wall-clock hour/minute across DST.
 */
export function addCalendarDaysInTimezone(
  baseDate,
  daysToAdd,
  { hour = null, minute = null, timeZone = 'Asia/Kolkata' } = {}
) {
  const parts = getZonedParts(baseDate, timeZone);
  const shiftedUtcCal = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + daysToAdd, 12, 0, 0));

  return zonedWallTimeToUtc(
    {
      year: shiftedUtcCal.getUTCFullYear(),
      month: shiftedUtcCal.getUTCMonth() + 1,
      day: shiftedUtcCal.getUTCDate(),
      hour: hour !== null ? hour : parts.hour,
      minute: minute !== null ? minute : parts.minute,
      second: 0,
    },
    timeZone
  );
}

/**
 * Computes the next trigger timestamp for recurring reminders while preserving wall-clock time across DST.
 */
export function computeNextOccurrence({
  fromDate = new Date(),
  recurrence = 'NONE',
  recurrenceConfig = {},
  timezone = 'Asia/Kolkata',
  now = new Date(),
} = {}) {
  if (!recurrence || recurrence === 'NONE') return null;

  const safeTz = resolveTimezone(timezone);
  const baseParts = getZonedParts(fromDate, safeTz);
  const targetHour =
    typeof recurrenceConfig?.hour === 'number' ? recurrenceConfig.hour : baseParts.hour;
  const targetMinute =
    typeof recurrenceConfig?.minute === 'number' ? recurrenceConfig.minute : baseParts.minute;

  let candidate = new Date(fromDate.getTime());
  let guard = 0;

  // Advance until candidate is strictly in the future relative to `fromDate` and `now` (at least after fromDate)
  do {
    guard += 1;
    if (recurrence === 'DAILY') {
      candidate = addCalendarDaysInTimezone(candidate, 1, {
        hour: targetHour,
        minute: targetMinute,
        timeZone: safeTz,
      });
    } else if (recurrence === 'WEEKLY') {
      candidate = addCalendarDaysInTimezone(candidate, 7, {
        hour: targetHour,
        minute: targetMinute,
        timeZone: safeTz,
      });
    } else if (recurrence === 'MONTHLY') {
      const cur = getZonedParts(candidate, safeTz);
      const nextMonthIdx = cur.month; // cur.month is 1..12, so JS month index cur.month = next month
      const targetYear = cur.year + Math.floor(nextMonthIdx / 12);
      const targetMonthOneBased = (nextMonthIdx % 12) + 1;
      const desiredDay =
        typeof recurrenceConfig?.dayOfMonth === 'number' ? recurrenceConfig.dayOfMonth : baseParts.day;
      const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonthOneBased, 0)).getUTCDate();
      const clampedDay = Math.min(desiredDay, daysInTargetMonth);

      candidate = zonedWallTimeToUtc(
        {
          year: targetYear,
          month: targetMonthOneBased,
          day: clampedDay,
          hour: targetHour,
          minute: targetMinute,
          second: 0,
        },
        safeTz
      );
    } else {
      return null;
    }
  } while (candidate.getTime() <= now.getTime() && guard < 400);

  return candidate;
}

const WEEKDAY_NAMES = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

function parseTimeExpression(text) {
  // Matches e.g. "at 9 AM", "at 9:30 pm", "at 14:15", "9am"
  const match = text.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
  if (!match) return null;

  let hour = Number(match[1]);
  const minute = match[2] ? Number(match[2]) : 0;
  const meridiem = match[3] ? match[3].toLowerCase() : null;

  if (minute < 0 || minute > 59) return null;

  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
  } else if (hour > 23) {
    return null;
  }

  return { hour, minute, matchedPhrase: match[0] };
}

/**
 * Deterministic natural-language reminder parser handling common patterns:
 * - "Remind me in 30 minutes to take a break"
 * - "Remind me tomorrow at 9 AM to study Java"
 * - "Remind me every Monday at 8 AM to review my projects"
 * - "Remind me every day at 7:30 PM to log daily progress"
 */
export function parseNaturalReminderDeterministic(
  text = '',
  { timezone = 'Asia/Kolkata', now = new Date() } = {}
) {
  const raw = String(text || '').trim();
  if (!raw) return null;

  const safeTz = resolveTimezone(timezone);
  const lower = raw.toLowerCase();

  // 1. Relative offset: "in X minutes / hours / days"
  const relMatch = lower.match(/\bin\s+(\d+)\s+(minute|minutes|min|mins|hour|hours|hr|hrs|day|days)\b/i);
  if (relMatch) {
    const qty = Number(relMatch[1]);
    const unit = relMatch[2].toLowerCase();
    let offsetMs = 0;
    if (unit.startsWith('min')) offsetMs = qty * 60 * 1000;
    else if (unit.startsWith('h')) offsetMs = qty * 60 * 60 * 1000;
    else if (unit.startsWith('d')) offsetMs = qty * 24 * 60 * 60 * 1000;

    if (offsetMs > 0) {
      const dueAt = new Date(now.getTime() + offsetMs);
      const parts = getZonedParts(dueAt, safeTz);
      const title = cleanReminderTitle(raw, [relMatch[0]]);
      return {
        title: title || raw,
        dueAt,
        timezone: safeTz,
        recurrence: 'NONE',
        recurrenceConfig: {
          hour: parts.hour,
          minute: parts.minute,
          dayOfWeek: parts.dayOfWeek,
          dayOfMonth: parts.day,
        },
        priority: inferPriority(lower),
        category: inferCategory(lower),
      };
    }
  }

  // 2. Recurring: "every day / daily / every <weekday> / every month"
  const timeParsed = parseTimeExpression(lower);
  const hour = timeParsed ? timeParsed.hour : 9;
  const minute = timeParsed ? timeParsed.minute : 0;
  const nowParts = getZonedParts(now, safeTz);

  if (/\b(every\s+day|daily)\b/i.test(lower)) {
    let dueAt = zonedWallTimeToUtc(
      { year: nowParts.year, month: nowParts.month, day: nowParts.day, hour, minute, second: 0 },
      safeTz
    );
    if (dueAt.getTime() <= now.getTime()) {
      dueAt = addCalendarDaysInTimezone(dueAt, 1, { hour, minute, timeZone: safeTz });
    }
    const dueParts = getZonedParts(dueAt, safeTz);
    return {
      title: cleanReminderTitle(raw, ['every day', 'daily', timeParsed?.matchedPhrase]),
      dueAt,
      timezone: safeTz,
      recurrence: 'DAILY',
      recurrenceConfig: { hour, minute, dayOfWeek: dueParts.dayOfWeek, dayOfMonth: dueParts.day },
      priority: inferPriority(lower),
      category: inferCategory(lower),
    };
  }

  const everyWeekdayMatch = lower.match(
    /\bevery\s+(sunday|sun|monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thur|thu|friday|fri|saturday|sat)\b/i
  );
  if (everyWeekdayMatch) {
    const targetDow = WEEKDAY_NAMES[everyWeekdayMatch[1].toLowerCase()];
    let deltaDays = (targetDow - nowParts.dayOfWeek + 7) % 7;
    let dueAt = addCalendarDaysInTimezone(now, deltaDays, { hour, minute, timeZone: safeTz });
    if (dueAt.getTime() <= now.getTime()) {
      dueAt = addCalendarDaysInTimezone(dueAt, 7, { hour, minute, timeZone: safeTz });
    }
    const dueParts = getZonedParts(dueAt, safeTz);
    return {
      title: cleanReminderTitle(raw, [everyWeekdayMatch[0], timeParsed?.matchedPhrase]),
      dueAt,
      timezone: safeTz,
      recurrence: 'WEEKLY',
      recurrenceConfig: { hour, minute, dayOfWeek: targetDow, dayOfMonth: dueParts.day },
      priority: inferPriority(lower),
      category: inferCategory(lower),
    };
  }

  if (/\b(every\s+month|monthly)\b/i.test(lower)) {
    let dueAt = zonedWallTimeToUtc(
      { year: nowParts.year, month: nowParts.month, day: nowParts.day, hour, minute, second: 0 },
      safeTz
    );
    if (dueAt.getTime() <= now.getTime()) {
      dueAt = computeNextOccurrence({
        fromDate: dueAt,
        recurrence: 'MONTHLY',
        recurrenceConfig: { hour, minute, dayOfMonth: nowParts.day },
        timezone: safeTz,
        now,
      });
    }
    const dueParts = getZonedParts(dueAt, safeTz);
    return {
      title: cleanReminderTitle(raw, ['every month', 'monthly', timeParsed?.matchedPhrase]),
      dueAt,
      timezone: safeTz,
      recurrence: 'MONTHLY',
      recurrenceConfig: { hour, minute, dayOfWeek: dueParts.dayOfWeek, dayOfMonth: dueParts.day },
      priority: inferPriority(lower),
      category: inferCategory(lower),
    };
  }

  // 3. "tomorrow" or "today" with optional time
  if (/\btomorrow\b/i.test(lower)) {
    const dueAt = addCalendarDaysInTimezone(now, 1, { hour, minute, timeZone: safeTz });
    const dueParts = getZonedParts(dueAt, safeTz);
    return {
      title: cleanReminderTitle(raw, ['tomorrow', timeParsed?.matchedPhrase]),
      dueAt,
      timezone: safeTz,
      recurrence: 'NONE',
      recurrenceConfig: { hour, minute, dayOfWeek: dueParts.dayOfWeek, dayOfMonth: dueParts.day },
      priority: inferPriority(lower),
      category: inferCategory(lower),
    };
  }

  if (/\btoday\b/i.test(lower) || timeParsed) {
    let dueAt = zonedWallTimeToUtc(
      { year: nowParts.year, month: nowParts.month, day: nowParts.day, hour, minute, second: 0 },
      safeTz
    );
    if (dueAt.getTime() <= now.getTime()) {
      dueAt = addCalendarDaysInTimezone(dueAt, 1, { hour, minute, timeZone: safeTz });
    }
    const dueParts = getZonedParts(dueAt, safeTz);
    return {
      title: cleanReminderTitle(raw, ['today', timeParsed?.matchedPhrase]),
      dueAt,
      timezone: safeTz,
      recurrence: 'NONE',
      recurrenceConfig: { hour, minute, dayOfWeek: dueParts.dayOfWeek, dayOfMonth: dueParts.day },
      priority: inferPriority(lower),
      category: inferCategory(lower),
    };
  }

  return null;
}

function cleanReminderTitle(raw, phrasesToStrip = []) {
  // Prefer text after "to ..." if it follows a time phrase
  const toMatch = raw.match(/\bto\s+(.+)$/i);
  if (toMatch && toMatch[1].trim().length >= 3) {
    let candidate = toMatch[1].trim();
    for (const p of phrasesToStrip) {
      if (!p) continue;
      const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      candidate = candidate.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), '');
    }
    candidate = candidate.replace(/\s+/g, ' ').replace(/^[,.\-:\s]+|[,.\-:\s]+$/g, '').trim();
    if (candidate.length >= 2) {
      return candidate.charAt(0).toUpperCase() + candidate.slice(1);
    }
  }

  let cleaned = raw.replace(/^remind\s+me\s+/i, '');
  for (const p of phrasesToStrip) {
    if (!p) continue;
    const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleaned = cleaned.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), '');
  }
  cleaned = cleaned
    .replace(/^(to|that)\s+/i, '')
    .replace(/\s+/g, ' ')
    .replace(/^[,.\-:\s]+|[,.\-:\s]+$/g, '')
    .trim();

  if (!cleaned) return raw.slice(0, 160);
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1, 160);
}

function inferPriority(lower = '') {
  if (/\b(urgent|asap|immediately|critical)\b/.test(lower)) return 'URGENT';
  if (/\b(important|high priority|exam|interview|deadline|viva)\b/.test(lower)) return 'HIGH';
  return 'MEDIUM';
}

function inferCategory(lower = '') {
  if (/\b(java|dsa|study|exam|homework|assignment|revision|learn|college)\b/.test(lower)) {
    return 'STUDY';
  }
  if (/\b(project|jarvis|deploy|git|code|repo|meeting)\b/.test(lower)) return 'PROJECT';
  if (/\b(break|water|stretch|workout|doctor|medicine|sleep|walk|health)\b/.test(lower)) {
    return 'HEALTH';
  }
  if (/\b(bill|pay|rent|invoice|bank|tax)\b/.test(lower)) return 'FINANCE';
  if (/\b(work|office|client|standup|report)\b/.test(lower)) return 'WORK';
  return 'GENERAL';
}
