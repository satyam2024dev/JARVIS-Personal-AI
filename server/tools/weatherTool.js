const WEATHER_TIMEOUT_MS = 8000;

const WMO_WEATHER_CODES = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Foggy',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  56: 'Light freezing drizzle',
  57: 'Dense freezing drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  66: 'Light freezing rain',
  67: 'Heavy freezing rain',
  71: 'Slight snowfall',
  73: 'Moderate snowfall',
  75: 'Heavy snowfall',
  77: 'Snow grains',
  80: 'Slight rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  85: 'Slight snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with slight hail',
  99: 'Thunderstorm with heavy hail',
};

function describeWeatherCode(code) {
  return WMO_WEATHER_CODES[code] || `Weather code ${code}`;
}

async function fetchJsonWithTimeout(url, signal, timeoutMs = WEATHER_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Weather request timed out')), timeoutMs);
  const onAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      controller.abort(signal.reason);
    } else {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  }

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Open-Meteo API error (HTTP ${res.status})`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

export const weatherToolDefinition = {
  name: 'get_weather',
  description:
    'Fetch live current weather and short-term forecast for a city or location using Open-Meteo.',
  parameters: {
    type: 'object',
    properties: {
      location: {
        type: 'string',
        description: 'City or location name, e.g. "Mumbai", "London", "Bengaluru".',
      },
      forecastDays: {
        type: 'integer',
        description: 'Number of forecast days to include (1 to 5, default 3).',
      },
    },
    required: ['location'],
    additionalProperties: false,
  },
  getStatusText: (args) =>
    args?.location ? `Fetching weather for ${String(args.location).slice(0, 40)}...` : 'Fetching weather...',
  timeoutMs: 10000,
  async execute(args = {}, context = {}) {
    const locationQuery = typeof args.location === 'string' ? args.location.trim() : '';
    if (!locationQuery || locationQuery.length > 100) {
      return {
        success: false,
        error: 'Please provide a valid city or location name (1-100 characters).',
      };
    }

    const rawDays = Number.isInteger(args.forecastDays) ? args.forecastDays : 3;
    const forecastDays = Math.min(5, Math.max(1, rawDays));

    try {
      const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
        locationQuery
      )}&count=1&language=en&format=json`;
      const geoData = await fetchJsonWithTimeout(geoUrl, context.signal);

      const place = Array.isArray(geoData?.results) ? geoData.results[0] : null;
      if (!place) {
        return {
          success: false,
          error: `Could not find location "${locationQuery}". Please try a more specific city name.`,
        };
      }

      const weatherUrl =
        `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(place.latitude)}` +
        `&longitude=${encodeURIComponent(place.longitude)}` +
        `&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m` +
        `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
        `&timezone=auto&forecast_days=${forecastDays}`;

      const weatherData = await fetchJsonWithTimeout(weatherUrl, context.signal);
      const current = weatherData?.current || {};
      const daily = weatherData?.daily || {};

      const forecast = Array.isArray(daily.time)
        ? daily.time.map((dateStr, idx) => ({
            date: dateStr,
            condition: describeWeatherCode(daily.weather_code?.[idx]),
            tempMaxC: daily.temperature_2m_max?.[idx] ?? null,
            tempMinC: daily.temperature_2m_min?.[idx] ?? null,
            precipitationProbabilityPercent: daily.precipitation_probability_max?.[idx] ?? null,
          }))
        : [];

      return {
        success: true,
        location: {
          name: place.name,
          region: place.admin1 || null,
          country: place.country || null,
          latitude: place.latitude,
          longitude: place.longitude,
        },
        observationTime: current.time || null,
        timezone: weatherData?.timezone || place.timezone || null,
        current: {
          temperatureC: current.temperature_2m ?? null,
          apparentTemperatureC: current.apparent_temperature ?? null,
          humidityPercent: current.relative_humidity_2m ?? null,
          windSpeedKmh: current.wind_speed_10m ?? null,
          condition: describeWeatherCode(current.weather_code),
        },
        forecast,
      };
    } catch (err) {
      if (err?.name === 'AbortError' && context.signal?.aborted) {
        throw err;
      }
      return {
        success: false,
        error: err?.message || 'Unable to fetch weather data right now.',
      };
    }
  },
};
