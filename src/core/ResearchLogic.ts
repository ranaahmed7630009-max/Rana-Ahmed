import type {
  FactCheckVerdict,
  NewsCategory,
  SummaryLength,
  WebpageFormSummary,
  WebpageLinkItem,
} from '../shared/types';

const PRIVATE_IPV4_CIDR_MATCHERS = [
  /^0\./,
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.168\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^224\./,
  /^255\./,
];

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase();
  if (!clean) return true;
  if (clean === '::' || clean === '::1') return true;
  if (clean.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(clean.slice('::ffff:'.length));
  }
  if (/^(fc|fd|fe80|ff)/i.test(clean)) return true;
  return PRIVATE_IPV4_CIDR_MATCHERS.some((rx) => rx.test(clean));
}

export function isBlockedLocalHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === 'localhost.localdomain' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.local') ||
    host.endsWith('.localhost') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return true;
  }
  return isPrivateOrReservedIp(host);
}

export function validatePublicHttpUrl(
  rawInput: string,
): { ok: true; url: string; parsed: URL; domain: string } | { ok: false; reason: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, reason: 'Please provide a valid website URL.' };
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:') ||
    lower.startsWith('ftp:')
  ) {
    return { ok: false, reason: 'Only public http:// and https:// URLs are permitted.' };
  }

  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, reason: 'Only http and https URLs are permitted.' };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, reason: 'Embedded URL credentials are not permitted.' };
    }
    if (isBlockedLocalHostname(parsed.hostname)) {
      return {
        ok: false,
        reason: 'Private, loopback, and internal network addresses cannot be accessed.',
      };
    }
    return {
      ok: true,
      url: parsed.toString(),
      parsed,
      domain: parsed.hostname.replace(/^www\./, ''),
    };
  } catch {
    return { ok: false, reason: 'Invalid URL format.' };
  }
}

export function deriveDomainFromUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'web';
  }
}

export function deriveFaviconUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (isBlockedLocalHostname(parsed.hostname)) {
      return null;
    }
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(parsed.hostname)}&sz=64`;
  } catch {
    return null;
  }
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 && n < 0x10ffff ? String.fromCodePoint(n) : ' ';
    });
}

export function stripHtmlTags(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<\/(p|div|h[1-6]|li|tr|section|article|blockquote)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

export interface ExtractedWebpageInfo {
  title: string;
  publishedAt: string | null;
  robotsRestricted: boolean;
  restrictionReason: string | null;
  textContent: string;
  links: WebpageLinkItem[];
  forms: WebpageFormSummary[];
}

export function extractWebpageInfo(html: string, baseUrl: string): ExtractedWebpageInfo {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch?.[1]
    ? decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, ' ').trim()
    : deriveDomainFromUrl(baseUrl);

  const metaDateMatch =
    html.match(
      /<meta[^>]+(?:property|name)=["'](?:article:published_time|datePublished|publish-date|pubdate|DC\.date\.issued|og:updated_time)["'][^>]+content=["']([^"']+)["']/i,
    ) ??
    html.match(
      /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:article:published_time|datePublished|publish-date|pubdate)["']/i,
    ) ??
    html.match(/<time[^>]+datetime=["']([^"']+)["']/i);
  const publishedAt = metaDateMatch?.[1]?.trim() || null;

  const robotsMatch = html.match(
    /<meta[^>]+name=["']robots["'][^>]+content=["']([^"']+)["']/i,
  );
  const robotsValue = (robotsMatch?.[1] ?? '').toLowerCase();
  const robotsRestricted =
    robotsValue.includes('noarchive') || robotsValue.includes('nosnippet');

  const rawText = stripHtmlTags(html);
  const lower = rawText.toLowerCase();
  let restrictionReason: string | null = null;
  if (
    rawText.length < 300 &&
    (lower.includes('enable javascript') ||
      lower.includes('just a moment...') ||
      lower.includes('access denied') ||
      lower.includes('subscribe to read'))
  ) {
    restrictionReason =
      'This website restricts automated access (login, paywall, or anti-bot verification).';
  }

  // Extract clean navigation links
  const links: WebpageLinkItem[] = [];
  const seenUrls = new Set<string>();
  const linkRegex = /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let linkMatch: RegExpExecArray | null;
  while ((linkMatch = linkRegex.exec(html)) !== null && links.length < 25) {
    const rawHref = (linkMatch[1] ?? '').trim();
    const label = decodeHtmlEntities((linkMatch[2] ?? '').replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (!rawHref || !label || label.length < 2 || label.length > 90) continue;
    try {
      const resolved = new URL(rawHref, baseUrl);
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
      if (isBlockedLocalHostname(resolved.hostname)) continue;
      const finalHref = resolved.toString();
      if (seenUrls.has(finalHref)) continue;
      seenUrls.add(finalHref);
      links.push({ text: label, url: finalHref });
    } catch {
      // ignore invalid link
    }
  }

  // Detect HTML forms (read-only notice; never auto-submit!)
  const forms: WebpageFormSummary[] = [];
  const formRegex = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  let formMatch: RegExpExecArray | null;
  while ((formMatch = formRegex.exec(html)) !== null && forms.length < 8) {
    const attrs = formMatch[1] ?? '';
    const inner = formMatch[2] ?? '';
    const actionMatch = attrs.match(/action=["']([^"']*)["']/i);
    const methodMatch = attrs.match(/method=["']([^"']*)["']/i);
    const fields: string[] = [];
    const inputRegex = /<(?:input|textarea|select)\b[^>]*name=["']([^"']+)["']/gi;
    let fieldMatch: RegExpExecArray | null;
    while ((fieldMatch = inputRegex.exec(inner)) !== null && fields.length < 8) {
      const fname = fieldMatch[1]?.trim();
      if (fname && !fields.includes(fname)) fields.push(fname);
    }
    forms.push({
      action: actionMatch?.[1]?.trim() || '(current page)',
      method: (methodMatch?.[1]?.trim() || 'GET').toUpperCase(),
      fieldNames: fields,
    });
  }

  return {
    title,
    publishedAt,
    robotsRestricted,
    restrictionReason,
    textContent: rawText.slice(0, 18000),
    links,
    forms,
  };
}

export function wrapUntrustedWebContent(sourceUrl: string, rawText: string): string {
  const sanitized = rawText
    .replace(/<\/?untrusted_webpage_data>/gi, '[delimiter-stripped]')
    .slice(0, 16000);
  return `<untrusted_webpage_data source="${sourceUrl}">\n${sanitized}\n</untrusted_webpage_data>`;
}

export function evaluateNewsFreshness(
  pubDateRaw: string | null | undefined,
  nowMs = Date.now(),
): {
  publishedAtIso: string | null;
  ageHours: number | null;
  ageLabel: string;
  isBreakingFresh: boolean;
} {
  if (!pubDateRaw || !pubDateRaw.trim()) {
    return {
      publishedAtIso: null,
      ageHours: null,
      ageLabel: 'Date unavailable',
      isBreakingFresh: false,
    };
  }
  const parsedMs = Date.parse(pubDateRaw);
  if (Number.isNaN(parsedMs)) {
    return {
      publishedAtIso: pubDateRaw.trim(),
      ageHours: null,
      ageLabel: pubDateRaw.trim(),
      isBreakingFresh: false,
    };
  }
  const ageHours = Math.max(0, (nowMs - parsedMs) / (1000 * 60 * 60));
  let ageLabel: string;
  if (ageHours < 1) {
    ageLabel = `${Math.max(1, Math.round(ageHours * 60))}m ago`;
  } else if (ageHours < 24) {
    ageLabel = `${Math.round(ageHours)}h ago`;
  } else {
    const days = Math.round(ageHours / 24);
    ageLabel = `${days}d ago`;
  }
  return {
    publishedAtIso: new Date(parsedMs).toISOString(),
    ageHours,
    ageLabel,
    isBreakingFresh: ageHours <= 48,
  };
}

export interface ParsedRssItem {
  title: string;
  url: string;
  summary: string;
  sourceName: string;
  publishedAt: string | null;
}

export function parseNewsRssXml(xml: string, limit = 12): ParsedRssItem[] {
  const items: ParsedRssItem[] = [];
  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;

  while ((match = itemRegex.exec(xml)) !== null && items.length < limit) {
    const block = match[1] ?? '';
    const extractTag = (tag: string): string => {
      const tagMatch = block.match(
        new RegExp(`<${tag}\\b[^>]*>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?<\\/${tag}>`, 'i'),
      );
      return decodeHtmlEntities((tagMatch?.[1] ?? '').trim());
    };

    const rawTitle = extractTag('title');
    const url = extractTag('link');
    if (!rawTitle || !url) continue;

    const sourceMatch = block.match(/<source\b[^>]*>([\s\S]*?)<\/source>/i);
    let sourceName = decodeHtmlEntities((sourceMatch?.[1] ?? '').trim());
    let title = rawTitle;

    if (!sourceName && rawTitle.includes(' - ')) {
      const idx = rawTitle.lastIndexOf(' - ');
      sourceName = rawTitle.slice(idx + 3).trim();
      title = rawTitle.slice(0, idx).trim();
    } else if (sourceName && rawTitle.endsWith(` - ${sourceName}`)) {
      title = rawTitle.slice(0, -(` - ${sourceName}`).length).trim();
    }

    const rawDesc = extractTag('description');
    const summary = stripHtmlTags(rawDesc).slice(0, 320) || title;
    const pubDate = extractTag('pubDate') || null;

    items.push({
      title,
      url,
      summary,
      sourceName: sourceName || deriveDomainFromUrl(url),
      publishedAt: pubDate,
    });
  }

  return items;
}

export function describeWmoWeatherCode(code: number): string {
  if (code === 0) return 'Clear sky';
  if (code === 1) return 'Mainly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Foggy';
  if (code >= 51 && code <= 55) return 'Drizzle';
  if (code === 56 || code === 57) return 'Freezing drizzle';
  if (code >= 61 && code <= 65) return 'Rain';
  if (code === 66 || code === 67) return 'Freezing rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return 'Rain showers';
  if (code === 85 || code === 86) return 'Snow showers';
  if (code === 95) return 'Thunderstorm';
  if (code === 96 || code === 99) return 'Thunderstorm with hail';
  return 'Variable conditions';
}

export function normalizeNewsCategory(raw: unknown): NewsCategory {
  if (
    raw === 'breaking' ||
    raw === 'technology' ||
    raw === 'world' ||
    raw === 'science' ||
    raw === 'business'
  ) {
    return raw;
  }
  return 'breaking';
}

export function normalizeSummaryLength(raw: unknown): SummaryLength {
  if (raw === 'short' || raw === 'medium' || raw === 'detailed') {
    return raw;
  }
  return 'medium';
}

export function normalizeFactCheckVerdict(raw: unknown): FactCheckVerdict {
  if (raw === 'Supported' || raw === 'Contradicted' || raw === 'Unverified') {
    return raw;
  }
  return 'Unverified';
}

export function extractYouTubeVideoId(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id || null;
    }
    if (host.includes('youtube.com')) {
      const v = parsed.searchParams.get('v');
      if (v) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'shorts' || parts[0] === 'embed') && parts[1]) {
        return parts[1];
      }
    }
    return null;
  } catch {
    return null;
  }
}
