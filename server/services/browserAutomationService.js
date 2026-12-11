import { chromium } from 'playwright';

const BROWSER_TIMEOUT_MS = 20000;
const MAX_EXTRACTED_CHARS = 4500;

const BLOCKED_URL_PATTERNS = [
  /checkout/i,
  /payment/i,
  /billing/i,
  /purchase/i,
  /delete[-_]?account/i,
  /close[-_]?account/i,
  /transfer[-_]?funds/i,
];

const SENSITIVE_FIELD_PATTERNS = [
  /password/i,
  /passcode/i,
  /pin/i,
  /otp/i,
  /cvv/i,
  /cvc/i,
  /card[-_\s]?number/i,
  /credit[-_\s]?card/i,
  /ssn/i,
  /secret/i,
];

export function validatePublicWebUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error('A valid http or https URL is required.');
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid URL "${rawUrl}".`);
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`Protocol "${parsed.protocol}" is blocked. Only http: and https: URLs are permitted.`);
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === '169.254.169.254' ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Access to cloud metadata or internal hostnames is prohibited.');
  }

  if (BLOCKED_URL_PATTERNS.some((p) => p.test(parsed.href))) {
    throw new Error('Payment, checkout, or account-deletion pages are blocked by safety policy.');
  }

  return parsed.toString();
}

async function launchSafeBrowser() {
  try {
    return await chromium.launch({ headless: true, channel: 'msedge' });
  } catch {
    try {
      return await chromium.launch({ headless: true, channel: 'chrome' });
    } catch {
      return await chromium.launch({ headless: true });
    }
  }
}

export async function browserOpenAndExtract({ url, timeoutMs = BROWSER_TIMEOUT_MS } = {}) {
  const safeUrl = validatePublicWebUrl(url);
  const browser = await launchSafeBrowser();

  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(timeoutMs);

    await page.goto(safeUrl, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    await page.waitForTimeout(400);

    const extracted = await page.evaluate((maxChars) => {
      const title = document.title || '';
      const rawText = (document.body?.innerText || '').replace(/\s+\n/g, '\n').trim();
      const links = Array.from(document.querySelectorAll('a[href]'))
        .slice(0, 12)
        .map((a) => ({
          text: (a.textContent || '').trim().slice(0, 80),
          href: a.href,
        }))
        .filter((l) => l.text && /^https?:/i.test(l.href));

      return {
        title,
        textPreview: rawText.slice(0, maxChars),
        truncated: rawText.length > maxChars,
        links,
      };
    }, MAX_EXTRACTED_CHARS);

    return {
      success: true,
      url: page.url(),
      title: extracted.title,
      textPreview: extracted.textPreview,
      truncated: extracted.truncated,
      links: extracted.links,
    };
  } finally {
    await browser.close().catch(() => {});
  }
}

export async function browserSearchSite({
  url,
  query,
  inputSelector = 'input[type="search"], input[name="q"], input[name="search"], input[type="text"]',
  timeoutMs = BROWSER_TIMEOUT_MS,
} = {}) {
  if (typeof query !== 'string' || !query.trim()) {
    throw new Error('A search query string is required.');
  }

  const safeUrl = validatePublicWebUrl(url);
  const browser = await launchSafeBrowser();

  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(timeoutMs);

    await page.goto(safeUrl, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    const searchInput = page.locator(inputSelector).first();
    await searchInput.waitFor({ state: 'visible', timeout: 7000 });
    await searchInput.fill(query.trim());
    await searchInput.press('Enter');
    await page.waitForLoadState('domcontentloaded', { timeout: timeoutMs }).catch(() => {});
    await page.waitForTimeout(600);

    const extracted = await page.evaluate((maxChars) => ({
      title: document.title || '',
      textPreview: (document.body?.innerText || '').trim().slice(0, maxChars),
    }), MAX_EXTRACTED_CHARS);

    return {
      success: true,
      url: page.url(),
      query: query.trim(),
      title: extracted.title,
      textPreview: extracted.textPreview,
    };
  } finally {
    await browser.close().catch(() => {});
  }
}

export async function browserFillForm({
  url,
  fields = [],
  submit = false,
  submitSelector = 'button[type="submit"], input[type="submit"]',
  timeoutMs = BROWSER_TIMEOUT_MS,
} = {}) {
  const safeUrl = validatePublicWebUrl(url);
  if (!Array.isArray(fields) || fields.length === 0) {
    throw new Error('At least one { selector, value } field is required.');
  }

  for (const field of fields) {
    const sel = String(field?.selector || '');
    if (SENSITIVE_FIELD_PATTERNS.some((p) => p.test(sel))) {
      throw new Error(`Filling sensitive field "${sel}" is prohibited by security policy.`);
    }
  }

  const browser = await launchSafeBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(timeoutMs);
    await page.goto(safeUrl, { waitUntil: 'domcontentloaded', timeout: timeoutMs });

    const filledSelectors = [];
    for (const field of fields) {
      if (!field?.selector) continue;
      const loc = page.locator(field.selector).first();
      await loc.waitFor({ state: 'visible', timeout: 6000 });
      const inputType = ((await loc.getAttribute('type')) || '').toLowerCase();
      if (inputType === 'password') {
        throw new Error('Password inputs cannot be filled automatically.');
      }
      await loc.fill(String(field.value ?? ''));
      filledSelectors.push(field.selector);
    }

    if (submit === true) {
      const btn = page.locator(submitSelector).first();
      await btn.waitFor({ state: 'visible', timeout: 5000 });
      await btn.click();
      await page.waitForTimeout(500);
    }

    return {
      success: true,
      url: page.url(),
      title: await page.title(),
      filledSelectors,
      submitted: Boolean(submit),
    };
  } finally {
    await browser.close().catch(() => {});
  }
}

export async function browserClickElement({
  url,
  selector,
  timeoutMs = BROWSER_TIMEOUT_MS,
} = {}) {
  const safeUrl = validatePublicWebUrl(url);
  if (typeof selector !== 'string' || !selector.trim()) {
    throw new Error('Element CSS/text selector is required.');
  }
  if (BLOCKED_URL_PATTERNS.some((p) => p.test(selector))) {
    throw new Error('Clicking sensitive payment or account-deletion elements is prohibited.');
  }

  const browser = await launchSafeBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(timeoutMs);
    await page.goto(safeUrl, { waitUntil: 'domcontentloaded', timeout: timeoutMs });

    const target = page.locator(selector.trim()).first();
    await target.waitFor({ state: 'visible', timeout: 7000 });
    const labelText = (await target.innerText().catch(() => '')) || '';
    if (BLOCKED_URL_PATTERNS.some((p) => p.test(labelText))) {
      throw new Error(`Element "${labelText}" is blocked as a sensitive action.`);
    }

    await target.click();
    await page.waitForTimeout(500);

    return {
      success: true,
      clickedSelector: selector.trim(),
      clickedLabel: labelText.trim().slice(0, 120),
      url: page.url(),
      title: await page.title(),
    };
  } finally {
    await browser.close().catch(() => {});
  }
}
