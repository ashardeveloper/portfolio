import { z } from "zod";
import { EVENT_KINDS, isBot, parseUserAgent, recordEvent, referrerHost, resolveSource, visitorId } from "@/lib/analytics";
import { clientIp, isAdmin } from "@/lib/auth";
import { lookupGeo } from "@/lib/geo";

const bodySchema = z.object({
  kind: z.enum(EVENT_KINDS),
  path: z.string().trim().min(1).max(191),
  ref: z.string().max(64).optional().default(""),
  referrer: z.string().max(500).optional().default(""),
});

// At most 120 events per 10 minutes from one address, so a script cannot flood the table.
const LIMIT = 120;
const WINDOW_MS = 10 * 60 * 1000;
const hits = new Map<string, { count: number; resetAt: number }>();

function allowed(ip: string) {
  const now = Date.now();
  if (hits.size > 5000) for (const [k, v] of hits) if (v.resetAt < now) hits.delete(k);
  const entry = hits.get(ip);
  if (!entry || entry.resetAt < now) {
    hits.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  return ++entry.count <= LIMIT;
}

const done = () => new Response(null, { status: 204 });

export async function POST(req: Request) {
  try {
    // Only accept events sent by the site's own pages.
    const site = req.headers.get("sec-fetch-site");
    if (site && site !== "same-origin") return done();

    const ua = req.headers.get("user-agent") ?? "";
    if (isBot(ua)) return done();
    // Your own visits while signed in to the admin are not counted.
    if (await isAdmin()) return done();

    const text = await req.text();
    if (text.length > 2000) return done();
    const parsed = bodySchema.safeParse(JSON.parse(text));
    if (!parsed.success) return done();
    const { kind, ref, referrer } = parsed.data;

    const ip = await clientIp();
    if (!allowed(ip)) return done();

    // Pages are stored without query strings or fragments; link clicks are stored as a host name.
    const path = kind === "link" ? parsed.data.path.toLowerCase() : parsed.data.path.split(/[?#]/)[0];
    if (kind !== "link" && !path.startsWith("/")) return done();

    const [geo, agent] = [await lookupGeo(ip, req.headers), parseUserAgent(ua)];
    await recordEvent({
      kind,
      path: path.slice(0, 191),
      source: resolveSource(ref, referrer, ua),
      referrer: referrerHost(referrer),
      ...geo,
      ...agent,
      visitor: visitorId(ip, ua),
    });
  } catch (e) {
    console.error("[analytics] could not record event:", e instanceof Error ? e.message : e);
  }
  return done();
}
