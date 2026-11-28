import type { Metadata } from "next";
import Link from "next/link";
import { IgnoreThisBrowser, TrackingLinks } from "@/components/admin/AnalyticsTools";
import { analyticsTimeZone, buildReport, lastDays, loadEvents, type Row, type Visit } from "@/lib/analytics";
import { getAdminContent } from "@/lib/content";
import { siteUrl } from "@/lib/site";

export const metadata: Metadata = { title: "Analytics" };

const RANGES = [
  { key: "7", label: "7 days", days: 7, bucket: "day" },
  { key: "30", label: "30 days", days: 30, bucket: "day" },
  { key: "90", label: "90 days", days: 90, bucket: "week" },
  { key: "365", label: "12 months", days: 365, bucket: "month" },
] as const;

type Bucket = { label: string; title: string; visitors: number; views: number };

function bucketize(days: { day: string; visitors: number; views: number }[], by: "day" | "week" | "month"): Bucket[] {
  const short = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const month = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  const date = (d: string) => new Date(`${d}T00:00:00Z`);

  if (by === "day") {
    return days.map((d) => ({ label: short.format(date(d.day)), title: short.format(date(d.day)), ...d }));
  }
  const groups: (Bucket & { key: string })[] = [];
  days.forEach((d, i) => {
    const key = by === "week" ? String(Math.floor(i / 7)) : d.day.slice(0, 7);
    const last = groups.at(-1);
    if (last?.key === key) {
      last.visitors += d.visitors;
      last.views += d.views;
      if (by === "week") last.title = `${last.label} – ${short.format(date(d.day))}`;
    } else {
      const label = by === "week" ? short.format(date(d.day)) : month.format(date(d.day));
      groups.push({ key, label, title: label, visitors: d.visitors, views: d.views });
    }
  });
  return groups;
}

const plural = (n: number, word: string) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const { range: rangeKey } = await searchParams;
  const range = RANGES.find((r) => r.key === rangeKey) ?? RANGES[1];
  const tz = analyticsTimeZone();
  const dayKeys = lastDays(range.days, tz);

  let error = "";
  let events: Awaited<ReturnType<typeof loadEvents>> = [];
  try {
    // A day of margin on each side; buildReport keeps only the days in range for the time zone.
    events = await loadEvents(new Date(Date.parse(`${dayKeys[0]}T00:00:00Z`) - 86_400_000));
  } catch (e) {
    console.error("[analytics] could not load events:", e instanceof Error ? e.message : e);
    error = "Visitor data could not be loaded. Check the database connection and reload.";
  }
  const report = buildReport(events, dayKeys, tz);
  const buckets = bucketize(report.days, range.bucket);

  const { projects } = await getAdminContent();
  const titles = new Map(projects.map((p) => [`/projects/${p.slug}`, p.title]));
  const pageName = (path: string) =>
    path === "/" ? "Home" : path === "/projects" ? "All projects" : path === "/privacy" ? "Privacy" : (titles.get(path) ?? path);

  const kpis = [
    { label: "Visitors", value: report.visitors, note: "One person on one day" },
    { label: "Page views", value: report.views, note: report.visitors ? `${(report.views / report.visitors).toFixed(1)} per visitor` : "—" },
    { label: "CV downloads", value: report.cvDownloads, note: "Clicks on the CV" },
    { label: "Messages", value: report.contacts, note: "Sent from the contact form" },
  ];

  const bucketWord = range.bucket === "day" ? "day" : range.bucket === "week" ? "week" : "month";

  return (
    <div>
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan">Analytics</p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight">Who visits your portfolio</h1>
          <p className="mt-1.5 text-sm text-muted">
            Anonymous and cookie-free. Times are in {tz.replace("_", " ")}.
          </p>
        </div>
        <nav aria-label="Time range" className="flex rounded-full border border-line p-1">
          {RANGES.map((r) => (
            <Link
              key={r.key}
              href={`/admin/analytics?range=${r.key}`}
              aria-current={r.key === range.key ? "page" : undefined}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                r.key === range.key ? "bg-violet/20 text-ink" : "text-muted hover:text-ink"
              }`}
            >
              {r.label}
            </Link>
          ))}
        </nav>
      </header>

      {error && (
        <p role="alert" className="mb-6 rounded-2xl border border-todo/30 bg-todo/10 px-5 py-3 text-sm text-todo">
          {error}
        </p>
      )}

      <ul className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {kpis.map((k) => (
          <li key={k.label} className="glass rounded-2xl p-5">
            <p className="text-gradient font-display text-4xl font-bold tabular-nums">{k.value.toLocaleString("en")}</p>
            <p className="mt-1.5 text-sm font-medium">{k.label}</p>
            <p className="text-xs text-faint">{k.note}</p>
          </li>
        ))}
      </ul>

      <section className="glass mt-6 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-semibold">Visitors per {bucketWord}</h2>
          <p className="font-mono text-xs text-faint">Last {range.label}</p>
        </div>
        <VisitorsChart buckets={buckets} />
      </section>

      {report.visitors === 0 && !error ? (
        <p className="glass mt-6 rounded-2xl px-5 py-8 text-center text-sm text-muted">
          No visits recorded in this period yet. Share one of the tracking links below to see where visitors come from.
        </p>
      ) : (
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <Breakdown title="Sources" unit="visitors" rows={report.sources} />
          <Breakdown title="Countries" unit="visitors" rows={report.countries} badge />
          <Breakdown title="Cities" unit="visitors" rows={report.cities} badge empty="No city could be determined yet." />
          <Breakdown title="Pages" unit="views" rows={report.pages.map((r) => ({ ...r, label: pageName(r.label) }))} />
          <Breakdown title="Devices" unit="visitors" rows={report.devices} />
          <Breakdown title="Browsers" unit="visitors" rows={report.browsers} />
          <Breakdown
            title="Links clicked"
            unit="clicks"
            rows={report.links.map((r) => ({ ...r, label: r.label === "email" ? "Email address" : r.label }))}
            empty="No outgoing links clicked yet."
          />
        </div>
      )}

      {report.recent.length > 0 && (
        <section className="mt-10">
          <h2 className="font-display text-xl font-semibold">Recent visits</h2>
          <p className="mt-1 text-sm text-muted">The latest {report.recent.length} visits in this period, newest first.</p>
          <ul className="glass mt-4 divide-y divide-line rounded-2xl">
            {report.recent.map((v, i) => (
              <RecentVisit key={i} visit={v} tz={tz} pageName={pageName} />
            ))}
          </ul>
        </section>
      )}

      <section className="mt-10 grid gap-6">
        <div className="glass rounded-2xl">
          <div className="border-b border-line px-5 py-4">
            <h2 className="font-display text-lg font-semibold">Tracking links</h2>
            <p className="mt-1 text-sm text-muted">
              PDFs and most apps do not tell a website where a visitor came from. Use a different link in each place and the
              source shows up above. The <code className="font-mono text-xs">?ref=</code> part is removed from the address bar
              once the page opens, and any other value works too, such as <code className="font-mono text-xs">?ref=company-name</code>.
            </p>
          </div>
          <TrackingLinks siteUrl={siteUrl} />
        </div>

        <div className="glass rounded-2xl">
          <div className="border-b border-line px-5 py-4">
            <h2 className="font-display text-lg font-semibold">Your own visits</h2>
          </div>
          <IgnoreThisBrowser />
        </div>

        <p className="text-xs leading-relaxed text-faint">
          No cookies are set and IP addresses are never stored. A visitor is recognised for one day only by a hash that cannot be
          turned back into an address, so the same person on two days counts twice. Locations are estimated from the IP address
          with the offline{" "}
          <a href="https://db-ip.com" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">
            DB-IP
          </a>{" "}
          database: the country is usually right, the city is often the nearest large city. Bots, visits while signed in to the
          admin, and browsers that send the Global Privacy Control signal are not counted. Data older than 12 months is deleted
          automatically.
        </p>
      </section>
    </div>
  );
}

function VisitorsChart({ buckets }: { buckets: Bucket[] }) {
  const max = Math.max(2, ...buckets.map((b) => b.visitors));
  // A round number for the top of the y axis whose half is also a whole number: 2, 4, 6, 10, 20, 40 ...
  const magnitude = 10 ** Math.floor(Math.log10(max));
  const top = [1, 2, 4, 6, 10].map((m) => m * magnitude).find((s) => s >= max) ?? max;
  const labelEvery = Math.ceil(buckets.length / 8);

  return (
    <div className="mt-5">
      <div className="flex gap-3">
        <div className="flex h-44 w-8 shrink-0 flex-col justify-between pb-0.5 text-right font-mono text-[0.65rem] tabular-nums text-faint" aria-hidden>
          <span>{top}</span>
          <span>{Math.round(top / 2)}</span>
          <span>0</span>
        </div>
        <ol className="relative flex h-44 flex-1 items-end gap-[2px] border-b border-line" aria-label="Visitors per period">
          <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-line" />
          <span aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-line" />
          {buckets.map((b, i) => (
            <li key={i} className="group relative flex h-full flex-1 items-end justify-center">
              <span
                className="block w-full max-w-10 rounded-t-[4px] bg-violet transition-colors group-hover:bg-cyan"
                style={{ height: `${(b.visitors / top) * 100}%`, minHeight: b.visitors ? 3 : 0 }}
              />
              <span className="sr-only">
                {b.title}: {plural(b.visitors, "visitor")}, {plural(b.views, "page view")}
              </span>
              <span
                aria-hidden
                className="pointer-events-none absolute bottom-full z-10 mb-2 hidden whitespace-nowrap rounded-lg border border-line bg-raised px-3 py-2 text-xs shadow-xl group-hover:block"
              >
                <span className="block font-medium text-ink">{b.title}</span>
                <span className="block text-muted">{plural(b.visitors, "visitor")}</span>
                <span className="block text-muted">{plural(b.views, "page view")}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
      <div className="ml-11 mt-2 flex gap-[2px] font-mono text-[0.65rem] text-faint" aria-hidden>
        {buckets.map((b, i) => (
          <span key={i} className="flex-1 truncate text-center">
            {i % labelEvery === 0 ? b.label : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

function Breakdown({
  title,
  unit,
  rows,
  badge,
  empty = "Nothing recorded yet.",
}: {
  title: string;
  unit: string;
  rows: Row[];
  badge?: boolean;
  empty?: string;
}) {
  const total = rows.reduce((n, r) => n + r.value, 0);
  const max = Math.max(1, ...rows.map((r) => r.value));
  const shown = rows.slice(0, 8);
  const more = rows.slice(8);

  const item = (r: Row) => (
    <li key={`${r.label}|${r.code ?? ""}`} className="relative flex items-center justify-between gap-3 px-3 py-2 text-sm">
      <span aria-hidden className="absolute inset-y-0.5 left-0 rounded-md bg-violet/15" style={{ width: `${(r.value / max) * 100}%` }} />
      <span className="relative flex min-w-0 items-center gap-2">
        {badge && r.code && (
          <span className="shrink-0 rounded border border-line px-1 font-mono text-[0.6rem] text-muted">{r.code}</span>
        )}
        <span className="truncate">{r.label}</span>
      </span>
      <span className="relative shrink-0 font-mono text-xs tabular-nums text-muted">
        {r.value.toLocaleString("en")}
        <span className="ml-2 inline-block w-9 text-right text-faint">{total ? Math.round((r.value / total) * 100) : 0}%</span>
      </span>
    </li>
  );

  return (
    <section className="glass rounded-2xl p-4">
      <div className="mb-2 flex items-baseline justify-between px-1">
        <h2 className="font-display text-base font-semibold">{title}</h2>
        <span className="font-mono text-[0.65rem] uppercase tracking-[0.15em] text-faint">{unit}</span>
      </div>
      {rows.length === 0 ? (
        <p className="px-1 py-3 text-sm text-faint">{empty}</p>
      ) : (
        <>
          <ul className="space-y-0.5">{shown.map(item)}</ul>
          {more.length > 0 && (
            <details className="mt-1">
              <summary className="cursor-pointer px-3 py-1.5 text-xs text-cyan">Show {more.length} more</summary>
              <ul className="space-y-0.5">{more.map(item)}</ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}

function RecentVisit({ visit: v, tz, pageName }: { visit: Visit; tz: string; pageName: (p: string) => string }) {
  const when = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(v.start));
  const place = [v.city, v.region && v.region !== v.city ? v.region : "", v.country].filter(Boolean).join(", ") || "Unknown location";
  const minutes = Math.round((Date.parse(v.end) - Date.parse(v.start)) / 60000);

  return (
    <li className="flex flex-col gap-2 px-5 py-3.5 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium">{place}</span>
          <span className="rounded-full border border-line px-2 py-0.5 text-xs text-muted">{v.source}</span>
          {v.cv && <span className="rounded-full bg-cyan/15 px-2 py-0.5 text-xs text-cyan">Downloaded CV</span>}
          {v.contact && <span className="rounded-full bg-emerald-400/15 px-2 py-0.5 text-xs text-emerald-300">Sent a message</span>}
        </p>
        <p className="mt-1 truncate text-xs text-faint" title={v.pages.map(pageName).join(" → ")}>
          {v.pages.length ? v.pages.map(pageName).join(" → ") : "No pages recorded"}
        </p>
      </div>
      <div className="shrink-0 text-xs text-muted sm:text-right">
        <p className="tabular-nums">
          {when}
          {minutes > 0 ? ` · ${minutes} min` : ""}
        </p>
        <p className="text-faint">
          {v.device} · {v.browser} · {v.os}
        </p>
      </div>
    </li>
  );
}
