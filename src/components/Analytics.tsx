"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/*
 * Sends anonymous page views and a few interactions to /api/track.
 * No cookies. The visit's source (a ?ref= tracking link or the referring site) is kept in
 * sessionStorage for the tab, so moving between pages keeps the original source.
 */

type Kind = "view" | "cv" | "contact" | "link";
type Source = { ref: string; referrer: string };

const SOURCE_KEY = "pa_source";
export const IGNORE_KEY = "pa_ignore";
const TRACKING_PARAMS = ["ref", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];

let source: Source | null = null;
let lastView = { path: "", at: 0 };

function ignored(): boolean {
  try {
    if (localStorage.getItem(IGNORE_KEY) === "1") return true;
  } catch {}
  // Respect the browser's Global Privacy Control opt-out signal.
  return Boolean((navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl);
}

function currentSource(): Source {
  if (source) return source;
  const url = new URL(window.location.href);
  const tagged = TRACKING_PARAMS.some((p) => url.searchParams.has(p));
  // A tracking link opened in a tab that already has a source starts a fresh one.
  if (!tagged) {
    try {
      const saved = sessionStorage.getItem(SOURCE_KEY);
      if (saved) return (source = JSON.parse(saved) as Source);
    } catch {}
  }

  const ref = (url.searchParams.get("ref") || url.searchParams.get("utm_source") || "").slice(0, 64);
  let referrer = "";
  try {
    if (document.referrer && new URL(document.referrer).host !== window.location.host) {
      referrer = document.referrer.slice(0, 500);
    }
  } catch {}
  source = { ref, referrer };
  try {
    sessionStorage.setItem(SOURCE_KEY, JSON.stringify(source));
  } catch {}

  // Tidy the address bar so the tracking value is not copied or bookmarked along with the link.
  if (tagged) {
    TRACKING_PARAMS.forEach((p) => url.searchParams.delete(p));
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }
  return source;
}

export function track(kind: Kind, path: string = window.location.pathname) {
  if (ignored()) return;
  const body = JSON.stringify({ kind, path, ...currentSource() });
  try {
    if (navigator.sendBeacon?.("/api/track", new Blob([body], { type: "text/plain" }))) return;
  } catch {}
  fetch("/api/track", { method: "POST", body, keepalive: true }).catch(() => {});
}

function onLinkClick(event: MouseEvent) {
  if (event.type === "auxclick" && event.button !== 1) return; // only the middle button opens links
  const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!anchor) return;
  const href = anchor.getAttribute("href") ?? "";
  if (href.startsWith("mailto:")) return track("link", "email");
  let url: URL;
  try {
    url = new URL(anchor.href, window.location.href);
  } catch {
    return;
  }
  if (url.origin === window.location.origin) {
    if (/\.pdf$/i.test(url.pathname)) track("cv", url.pathname);
  } else if (url.protocol === "https:" || url.protocol === "http:") {
    track("link", url.hostname.replace(/^www\./, ""));
  }
}

export function Analytics() {
  const pathname = usePathname();

  useEffect(() => {
    // Ignore the repeat that React's development mode causes, and quick re-renders of the same page.
    const now = Date.now();
    if (lastView.path === pathname && now - lastView.at < 1500) return;
    lastView = { path: pathname, at: now };
    track("view", pathname);
  }, [pathname]);

  useEffect(() => {
    document.addEventListener("click", onLinkClick, true);
    document.addEventListener("auxclick", onLinkClick, true);
    return () => {
      document.removeEventListener("click", onLinkClick, true);
      document.removeEventListener("auxclick", onLinkClick, true);
    };
  }, []);

  return null;
}
