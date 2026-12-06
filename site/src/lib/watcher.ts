import { useEffect, useState } from "react";

/** Published by the GitHub Action on the `status` branch. */
const STATUS_URL = import.meta.env.VITE_WATCHER_STATUS_URL ?? "https://raw.githubusercontent.com/GPoet/patoshi-check/status/status.json";

export interface WatcherStatus {
  checkedHeight: number;
  checkedAt: string;
  movedSinceBaseline: { blockHeight: number; txid: string; patoshiHeight: number; attributed: boolean }[];
}

/** Null until the watcher has published a status; failures stay silent (the live check does not depend on it). */
export function useWatcherStatus(): WatcherStatus | null {
  const [s, setS] = useState<WatcherStatus | null>(null);
  useEffect(() => {
    fetch(STATUS_URL, { signal: AbortSignal.timeout(8000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j && Number.isInteger(j.checkedHeight) && setS(j))
      .catch(() => undefined);
  }, []);
  return s;
}

export function minutesAgo(iso: string): string {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} minute${m === 1 ? "" : "s"} ago`;
  const h = Math.round(m / 60);
  return `${h} hour${h === 1 ? "" : "s"} ago`;
}
