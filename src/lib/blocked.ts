/**
 * Addresses that probed the site in November 2026: fake sign-ups, scripted
 * vote-code requests, password guessing and database probing, from a
 * rotating proxy network. Refused everywhere by the proxy (src/proxy.ts).
 *
 * Add to this list when a new one turns up in the logs. A Vercel firewall
 * rule (dashboard: Firewall → Custom rules) would do the same one layer
 * earlier.
 */
export const BLOCKED_IPS = new Set([
  "109.238.87.164",
  "95.164.158.55",
  "194.99.27.151",
  "140.235.169.151",
  "89.19.34.124",
  "45.147.233.32",
  "212.87.216.37",
  "193.163.92.17",
  "162.252.54.215",
  "194.110.150.241",
  "91.242.127.34",
  "64.49.38.101",
  "77.83.27.169",
  "178.20.30.192",
  "193.142.38.28",
  "193.202.16.213",
  "193.151.191.223",
  "83.97.119.116",
  "176.126.104.159",
  "83.97.117.21",
  "88.218.44.35",
  "91.132.198.34",
  "91.132.124.74",
  "185.77.222.191",
]);

/** The visitor's address as Vercel reports it (first hop of x-forwarded-for). */
export function clientIp(headers: Headers): string | null {
  return (headers.get("x-forwarded-for") ?? headers.get("x-real-ip") ?? "").split(",")[0]?.trim() || null;
}

export function isBlockedIp(ip: string | null | undefined): boolean {
  return Boolean(ip && BLOCKED_IPS.has(ip));
}
