// Pinned locale and timezone: output must not change with the viewer's device settings.
const int = new Intl.NumberFormat("en-US");
const btcFmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 });
const dateFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export const fmtInt = (n: number) => int.format(n);
export const fmtBtc = (sats: number) => btcFmt.format(sats / 1e8);
export const fmtDate = (unix: number) => `${dateFmt.format(new Date(unix * 1000))} UTC`;
export const fmtIsoTime = (iso: string) => `${new Date(iso).toISOString().slice(11, 19)} UTC`;

/** 0437cd7f8525...e5a597c9 */
export function middle(s: string, head = 10, tail = 8): string {
  return s.length <= head + tail + 1 ? s : `${s.slice(0, head)}…${s.slice(-tail)}`;
}

export function compactPow10(n: number): string {
  if (n >= 1e6) return `${n / 1e6}M`;
  if (n >= 1e3) return `${n / 1e3}k`;
  return String(n);
}
