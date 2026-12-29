export const FEED_ORIGIN = "https://apis.diamondexchapi.com";

const ID = "[A-Za-z0-9_-]+";

/** Documented JSON endpoints the proxy may call: [path pattern, sample key]. */
export const ENDPOINTS: [RegExp, string][] = [
  ["/api/sports", "/api/sports"],
  ["/api/betfair-result", "/api/betfair-result"],
  ["/api/score2?", "/api/score"],
  ["/api/mac88/tables", "/api/mac88/tables"],
  [`/api/mac88/odds/${ID}`, "/api/mac88/odds/:gameId"],
  [`/api/mac88/last-10-results/${ID}`, "/api/mac88/last-10-results/:gameId"],
  [`/api/mac88/result/${ID}/${ID}`, "/api/mac88/result/:gameId/:roundId"],
  ["/api/diamond-casino/tables", "/api/diamond-casino/tables"],
  [`/api/diamond-casino/odds/${ID}`, "/api/diamond-casino/odds/:gmId"],
  [`/api/diamond-casino/results/${ID}`, "/api/diamond-casino/results/:gmId"],
  [`/api/diamond-casino/result/${ID}/${ID}`, "/api/diamond-casino/result/:gmId/:roundId"],
  ["/api/virtual-cricket/matches", "/api/virtual-cricket/matches"],
  [`/api/virtual-cricket/odds/${ID}`, "/api/virtual-cricket/odds/:gameId"],
  [`/api/virtual-cricket/score/${ID}`, "/api/virtual-cricket/score/:gameId"],
  [`/api/virtual-cricket/last-10-results/${ID}`, "/api/virtual-cricket/last-10-results/:gameId"],
  [`/api/virtual-cricket/result/${ID}/${ID}`, "/api/virtual-cricket/result/:gameId/:roundId"],
  [`/api/${ID}/matches`, "/api/:sportName/matches"],
  [`/api/${ID}/odds`, "/api/:sportName/odds"],
].map(([p, k]) => [new RegExp(`^${p}$`), k]);

/** The rows in a response. Cricket uses data.data; other sports use names like data.soccerMatches. */
export function rowsOf(body: any): any[] {
  const data = body?.data;
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data)) return data.data;
  const key = Object.keys(data ?? {}).find((k) => /matches$/i.test(k) && Array.isArray(data[k]));
  return key ? data[key] : [];
}
