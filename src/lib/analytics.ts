import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { RowDataPacket } from "mysql2";
import { db, dbConfigured } from "./db";
import type { Geo } from "./geo";

/*
 * Privacy-friendly visitor analytics stored next to the content (MySQL, or data/analytics in file mode).
 * - No cookies and no IP addresses are stored.
 * - A visitor is a hash of IP + browser + a random salt that only lives in memory and changes every day,
 *   so the same person cannot be followed across days and the hash cannot be turned back into an IP.
 * - Events older than RETENTION_DAYS are deleted automatically.
 */

export const EVENT_KINDS = ["view", "cv", "contact", "link"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export type VisitEvent = {
  at: string; // ISO time, UTC
  kind: EventKind;
  path: string;
  source: string;
  referrer: string;
  country: string;
  region: string;
  city: string;
  device: string;
  browser: string;
  os: string;
  visitor: string;
};

const RETENTION_DAYS = 365;
const DIR = path.join(process.cwd(), "data", "analytics");
const FILE = path.join(DIR, "visits.ndjson");

const store = globalThis as typeof globalThis & {
  __visitSalt?: { day: string; salt: Buffer };
  __visitsPrunedOn?: string;
};

const utcDay = (d = new Date()) => d.toISOString().slice(0, 10);

/** Time zone used to group visits by day in the dashboard. */
export function analyticsTimeZone(): string {
  const tz = process.env.ANALYTICS_TIMEZONE || "Europe/Berlin";
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

/* ---------- Who is visiting ---------- */

export function visitorId(ip: string, userAgent: string): string {
  const day = utcDay();
  if (store.__visitSalt?.day !== day) store.__visitSalt = { day, salt: randomBytes(16) };
  return createHash("sha256").update(store.__visitSalt.salt).update(`${ip}|${userAgent}`).digest("hex").slice(0, 16);
}

const BOT =
  /bot|crawl|spider|slurp|scrape|headless|lighthouse|pagespeed|preview|monitor|uptime|facebookexternalhit|embedly|whatsapp|telegram|discord|curl|wget|python|axios|node-fetch|go-http|java\/|okhttp|phantom|puppeteer|playwright|selenium/i;

export const isBot = (ua: string) => !ua || BOT.test(ua);

export function parseUserAgent(ua: string): { device: string; browser: string; os: string } {
  const device = /iPad|Tablet/i.test(ua) ? "Tablet" : /Mobi|Android|iPhone|iPod/i.test(ua) ? "Mobile" : "Desktop";
  const browser = /LinkedInApp/i.test(ua)
    ? "LinkedIn app"
    : /Edg\//.test(ua)
      ? "Edge"
      : /OPR\/|Opera/.test(ua)
        ? "Opera"
        : /SamsungBrowser/.test(ua)
          ? "Samsung Internet"
          : /Firefox|FxiOS/.test(ua)
            ? "Firefox"
            : /Chrome|CriOS/.test(ua)
              ? "Chrome"
              : /Safari/.test(ua)
                ? "Safari"
                : "Other";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad|iPod/.test(ua)
        ? "iOS"
        : /CrOS/.test(ua)
          ? "ChromeOS"
          : /Mac OS X|Macintosh/.test(ua)
            ? "macOS"
            : /Linux/.test(ua)
              ? "Linux"
              : "Other";
  return { device, browser, os };
}

/* ---------- Where they came from ---------- */

/** Names for the ?ref= values used in tracking links. Anything else is shown as typed. */
const REF_NAMES: Record<string, string> = {
  cv: "CV",
  resume: "CV",
  lebenslauf: "CV",
  cover: "Cover letter",
  coverletter: "Cover letter",
  "cover-letter": "Cover letter",
  anschreiben: "Cover letter",
  linkedin: "LinkedIn",
  github: "GitHub",
  xing: "XING",
  email: "Email",
  indeed: "Indeed",
  stepstone: "StepStone",
};

const REFERRER_NAMES: [RegExp, string][] = [
  [/(^|\.)linkedin\.(com|cn)$|^lnkd\.in$|^com\.linkedin\.android$/, "LinkedIn"],
  [/(^|\.)github\.(com|io)$/, "GitHub"],
  [/(^|\.)google\.[a-z.]+$|^com\.google\.android/, "Google"],
  [/(^|\.)bing\.com$/, "Bing"],
  [/(^|\.)duckduckgo\.com$/, "DuckDuckGo"],
  [/(^|\.)ecosia\.org$/, "Ecosia"],
  [/(^|\.)yahoo\.com$/, "Yahoo"],
  [/(^|\.)xing\.com$/, "XING"],
  [/(^|\.)indeed\.[a-z.]+$/, "Indeed"],
  [/(^|\.)stepstone\.[a-z.]+$/, "StepStone"],
  [/(^|\.)(chatgpt\.com|openai\.com)$/, "ChatGPT"],
  [/(^|\.)perplexity\.ai$/, "Perplexity"],
  [/(^|\.)claude\.ai$/, "Claude"],
  [/^t\.co$|(^|\.)(twitter|x)\.com$/, "X (Twitter)"],
  [/(^|\.)(facebook\.com|fb\.com)$|^l\.facebook\.com$/, "Facebook"],
  [/(^|\.)instagram\.com$/, "Instagram"],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, "WhatsApp"],
  [/(^|\.)reddit\.com$/, "Reddit"],
  [/(^|\.)youtube\.com$/, "YouTube"],
  [/(^|\.)mail\.google\.com$|(^|\.)outlook\.(live|office)\.com$/, "Email"],
];

export function referrerHost(referrer: string): string {
  try {
    return new URL(referrer).hostname.replace(/^www\./, "").toLowerCase().slice(0, 191);
  } catch {
    return "";
  }
}

/** Turns a tracking-link value, the browser's referrer and the user agent into one readable source. */
export function resolveSource(ref: string, referrer: string, ua: string): string {
  const r = ref.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40);
  if (r) return REF_NAMES[r] ?? r.charAt(0).toUpperCase() + r.slice(1);

  const host = referrerHost(referrer);
  if (host) {
    for (const [pattern, name] of REFERRER_NAMES) if (pattern.test(host)) return name;
    return host.slice(0, 64);
  }
  // LinkedIn's in-app browser often sends no referrer, but it names itself in the user agent.
  if (/LinkedInApp/i.test(ua)) return "LinkedIn";
  return "Direct";
}

/* ---------- Storage ---------- */

export async function recordEvent(event: Omit<VisitEvent, "at">): Promise<void> {
  const at = new Date();
  if (dbConfigured()) {
    const pool = await db();
    await pool.query(
      `INSERT INTO portfolio_visits
        (created_at, kind, path, source, referrer, country, region, city, device, browser, os, visitor)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        at.toISOString().slice(0, 19).replace("T", " "),
        event.kind,
        event.path,
        event.source,
        event.referrer,
        event.country,
        event.region,
        event.city,
        event.device,
        event.browser,
        event.os,
        event.visitor,
      ],
    );
  } else {
    await fs.mkdir(DIR, { recursive: true });
    await fs.appendFile(FILE, JSON.stringify({ at: at.toISOString(), ...event }) + "\n", "utf8");
  }
  // Delete old events at most once a day; never let this break tracking.
  if (store.__visitsPrunedOn !== utcDay()) {
    store.__visitsPrunedOn = utcDay();
    prune().catch((e) => console.error("[analytics] cleanup failed:", e instanceof Error ? e.message : e));
  }
}

async function prune() {
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 86_400_000);
  if (dbConfigured()) {
    const pool = await db();
    await pool.query("DELETE FROM portfolio_visits WHERE created_at < ?", [
      cutoff.toISOString().slice(0, 19).replace("T", " "),
    ]);
  } else {
    const kept = (await readFileEvents()).filter((e) => new Date(e.at) >= cutoff);
    const tmp = `${FILE}.${process.pid}.tmp`;
    await fs.writeFile(tmp, kept.map((e) => JSON.stringify(e)).join("\n") + (kept.length ? "\n" : ""), "utf8");
    await fs.rename(tmp, FILE);
  }
}

async function readFileEvents(): Promise<VisitEvent[]> {
  let text: string;
  try {
    text = await fs.readFile(FILE, "utf8");
  } catch {
    return [];
  }
  const events: VisitEvent[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      // Skip a line that was cut off mid-write.
    }
  }
  return events;
}

/** All events since the given time, oldest first. */
export async function loadEvents(since: Date): Promise<VisitEvent[]> {
  if (dbConfigured()) {
    const pool = await db();
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT DATE_FORMAT(created_at, '%Y-%m-%dT%H:%i:%sZ') AS at, kind, path, source, referrer,
              country, region, city, device, browser, os, visitor
         FROM portfolio_visits WHERE created_at >= ? ORDER BY created_at, id`,
      [since.toISOString().slice(0, 19).replace("T", " ")],
    );
    return rows as VisitEvent[];
  }
  return (await readFileEvents()).filter((e) => new Date(e.at) >= since);
}

/* ---------- Reports ---------- */

export type Row = { label: string; value: number; code?: string };

export type Visit = {
  start: string;
  end: string;
  source: string;
  country: string;
  region: string;
  city: string;
  device: string;
  browser: string;
  os: string;
  pages: string[];
  cv: boolean;
  contact: boolean;
};

export type Report = {
  days: { day: string; visitors: number; views: number }[];
  visitors: number;
  views: number;
  cvDownloads: number;
  contacts: number;
  sources: Row[];
  countries: Row[];
  cities: Row[];
  pages: Row[];
  devices: Row[];
  browsers: Row[];
  links: Row[];
  recent: Visit[];
};

const dayFormat = (tz: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });

/** The last `count` calendar days in the given time zone, oldest first, as YYYY-MM-DD. */
export function lastDays(count: number, tz: string): string[] {
  const today = dayFormat(tz).format(new Date());
  const base = Date.parse(`${today}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => new Date(base - (count - 1 - i) * 86_400_000).toISOString().slice(0, 10));
}

function ranked(counts: Map<string, number>, limit = Infinity): Row[] {
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([label, value]) => ({ label, value }));
}

const bump = (m: Map<string, number>, key: string, by = 1) => m.set(key, (m.get(key) ?? 0) + by);

/**
 * Builds the dashboard report. A "visit" is one visitor on one day; its source and location
 * come from its first event, so moving between pages does not count as a new visit.
 */
export function buildReport(events: VisitEvent[], dayKeys: string[], tz: string): Report {
  const fmt = dayFormat(tz);
  const inRange = new Set(dayKeys);
  const perDay = new Map(dayKeys.map((d) => [d, { visitors: new Set<string>(), views: 0 }]));
  const visits = new Map<string, Visit>();

  const pageViews = new Map<string, number>();
  const linkClicks = new Map<string, number>();
  let views = 0;
  let cvDownloads = 0;
  let contacts = 0;

  for (const e of events) {
    const day = fmt.format(new Date(e.at));
    if (!inRange.has(day)) continue;
    const key = `${day}|${e.visitor}`;
    let visit = visits.get(key);
    if (!visit) {
      visit = {
        start: e.at,
        end: e.at,
        source: e.source,
        country: e.country,
        region: e.region,
        city: e.city,
        device: e.device,
        browser: e.browser,
        os: e.os,
        pages: [],
        cv: false,
        contact: false,
      };
      visits.set(key, visit);
    }
    visit.end = e.at;
    perDay.get(day)!.visitors.add(e.visitor);

    if (e.kind === "view") {
      views++;
      perDay.get(day)!.views++;
      bump(pageViews, e.path);
      if (visit.pages.at(-1) !== e.path) visit.pages.push(e.path);
    } else if (e.kind === "cv") {
      cvDownloads++;
      visit.cv = true;
    } else if (e.kind === "contact") {
      contacts++;
      visit.contact = true;
    } else if (e.kind === "link") {
      bump(linkClicks, e.path);
    }
  }

  const sources = new Map<string, number>();
  const countries = new Map<string, number>();
  const cities = new Map<string, number>();
  const devices = new Map<string, number>();
  const browsers = new Map<string, number>();
  for (const v of visits.values()) {
    bump(sources, v.source || "Direct");
    bump(countries, v.country || "");
    if (v.city) bump(cities, `${v.city}|${v.country}`);
    bump(devices, v.device || "Unknown");
    bump(browsers, v.browser || "Unknown");
  }

  const regionName = new Intl.DisplayNames(["en"], { type: "region" });
  const countryName = (code: string) => {
    if (!code) return "Unknown";
    try {
      return regionName.of(code) ?? code;
    } catch {
      return code;
    }
  };

  return {
    days: dayKeys.map((day) => ({ day, visitors: perDay.get(day)!.visitors.size, views: perDay.get(day)!.views })),
    visitors: visits.size,
    views,
    cvDownloads,
    contacts,
    sources: ranked(sources),
    countries: ranked(countries).map((r) => ({ label: countryName(r.label), value: r.value, code: r.label })),
    cities: ranked(cities).map((r) => {
      const [city, code] = r.label.split("|");
      return { label: city, value: r.value, code };
    }),
    pages: ranked(pageViews),
    devices: ranked(devices),
    browsers: ranked(browsers),
    links: ranked(linkClicks),
    recent: [...visits.values()].sort((a, b) => b.end.localeCompare(a.end)).slice(0, 30),
  };
}
