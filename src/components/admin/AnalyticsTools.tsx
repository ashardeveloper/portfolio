"use client";

import { useEffect, useState } from "react";
import { IGNORE_KEY } from "@/components/Analytics";

const LINKS = [
  { ref: "cv", label: "CV" },
  { ref: "cover", label: "Cover letter" },
  { ref: "linkedin", label: "LinkedIn" },
  { ref: "github", label: "GitHub" },
  { ref: "xing", label: "XING" },
  { ref: "email", label: "Email signature" },
];

export function TrackingLinks({ siteUrl }: { siteUrl: string }) {
  const [copied, setCopied] = useState("");
  const host = siteUrl.replace(/^https?:\/\//, "");

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      setTimeout(() => setCopied((c) => (c === text ? "" : c)), 1800);
    } catch {}
  }

  return (
    <ul className="divide-y divide-line">
      {LINKS.map((l) => {
        const url = `${host}/?ref=${l.ref}`;
        return (
          <li key={l.ref} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
            <span className="w-28 shrink-0 text-muted">{l.label}</span>
            <code className="min-w-0 flex-1 truncate font-mono text-xs text-ink">{url}</code>
            <button
              type="button"
              onClick={() => copy(url)}
              className="shrink-0 rounded-md border border-line px-2.5 py-1 text-xs text-muted hover:border-violet/50 hover:text-ink"
            >
              <span aria-live="polite">{copied === url ? "Copied" : "Copy"}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function IgnoreThisBrowser() {
  const [ignored, setIgnored] = useState<boolean | null>(null);

  useEffect(() => {
    try {
      setIgnored(localStorage.getItem(IGNORE_KEY) === "1");
    } catch {
      setIgnored(false);
    }
  }, []);

  function toggle() {
    const next = !ignored;
    try {
      if (next) localStorage.setItem(IGNORE_KEY, "1");
      else localStorage.removeItem(IGNORE_KEY);
      setIgnored(next);
    } catch {}
  }

  if (ignored === null) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm">
      <p className="text-muted">
        {ignored
          ? "Visits from this browser are not counted, even when you are signed out."
          : "Visits are not counted while you are signed in. Turn this on to skip this browser when signed out too (do it on your phone as well)."}
      </p>
      <button
        type="button"
        role="switch"
        aria-checked={ignored}
        onClick={toggle}
        className={`shrink-0 rounded-full border px-4 py-1.5 text-xs font-medium transition-colors ${
          ignored ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-300" : "border-line text-muted hover:text-ink"
        }`}
      >
        {ignored ? "This browser is ignored" : "Ignore this browser"}
      </button>
    </div>
  );
}
