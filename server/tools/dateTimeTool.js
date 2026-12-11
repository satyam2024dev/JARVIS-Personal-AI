const FALLBACK_TIMEZONE = 'Asia/Kolkata';

export function getDefaultTimezone() {
  const envTz = process.env.DEFAULT_TIMEZONE ? process.env.DEFAULT_TIMEZONE.trim() : '';
  return envTz || FALLBACK_TIMEZONE;
}

function isValidTimezone(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const dateTimeToolDefinition = {
  name: 'get_current_datetime',
  description:
    'Get the actual current date, time, weekday, year, and formatted timestamp for a given IANA timezone (defaults to Asia/Kolkata).',
  parameters: {
    type: 'object',
    properties: {
      timezone: {
        type: 'string',
        description:
          'Optional IANA timezone name, e.g. "Asia/Kolkata", "UTC", or "America/New_York". Defaults to server configured timezone.',
      },
    },
    additionalProperties: false,
  },
  getStatusText: () => 'Checking current time...',
  timeoutMs: 3000,
  async execute(args = {}) {
    const requestedTz = typeof args.timezone === 'string' ? args.timezone.trim() : '';
    const timezone = requestedTz || getDefaultTimezone();

    if (!isValidTimezone(timezone)) {
      return {
        success: false,
        error: `Invalid IANA timezone "${timezone}". Please use a valid timezone such as "Asia/Kolkata" or "UTC".`,
      };
    }

    const now = new Date();
    const dateFormatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const timeFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
    const dayFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'long',
    });
    const yearFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
    });
    const fullFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
      timeZoneName: 'short',
    });

    return {
      success: true,
      timezone,
      iso: now.toISOString(),
      date: dateFormatter.format(now),
      time: timeFormatter.format(now),
      day: dayFormatter.format(now),
      year: Number(yearFormatter.format(now)),
      formatted: fullFormatter.format(now),
    };
  },
};
