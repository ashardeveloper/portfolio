import "server-only";

import { isIP } from "node:net";
import path from "node:path";
import maxmind, { type Reader, type Response } from "maxmind";

export type Geo = { country: string; region: string; city: string };

type GeoRecord = { country_code?: string; state1?: string; city?: string };

/**
 * Offline IP-to-city lookup with the DB-IP Lite database (CC BY 4.0), shipped as an npm package.
 * The visitor's IP never leaves the server and is not stored; only the place name is kept.
 * Each database (IPv4, IPv6) is loaded into memory the first time it is needed.
 */
const DIR = path.join(process.cwd(), "node_modules", "@ip-location-db", "dbip-city-mmdb");

const store = globalThis as typeof globalThis & {
  __geoReaders?: Partial<Record<"v4" | "v6", Promise<Reader<Response> | null>>>;
};

function reader(family: "v4" | "v6") {
  const readers = (store.__geoReaders ??= {});
  readers[family] ??= maxmind.open(path.join(DIR, `dbip-city-ip${family}.mmdb`)).catch((e) => {
    console.error("[geo] could not open the location database:", e instanceof Error ? e.message : e);
    return null;
  });
  return readers[family]!;
}

const EMPTY: Geo = { country: "", region: "", city: "" };

/** Country hint from a proxy or CDN in front of the site, when it provides one. */
function headerCountry(h: Headers): string {
  const value = h.get("cf-ipcountry") || h.get("x-vercel-ip-country") || h.get("x-country-code") || "";
  return /^[A-Z]{2}$/.test(value) && value !== "XX" ? value : "";
}

export async function lookupGeo(rawIp: string, h: Headers): Promise<Geo> {
  const fallback = { ...EMPTY, country: headerCountry(h) };
  if (process.env.ANALYTICS_GEO === "off") return fallback;

  const ip = rawIp.replace(/^::ffff:/i, "");
  const family = isIP(ip);
  if (!family) return fallback;

  try {
    const db = await reader(family === 6 ? "v6" : "v4");
    // The DB-IP files use a flat layout rather than MaxMind's nested one.
    const hit = db?.get(ip) as unknown as GeoRecord | null | undefined;
    if (!hit?.country_code) return fallback;
    return {
      country: hit.country_code.slice(0, 2).toUpperCase(),
      region: (hit.state1 ?? "").slice(0, 100),
      city: (hit.city ?? "").slice(0, 100),
    };
  } catch {
    return fallback;
  }
}
