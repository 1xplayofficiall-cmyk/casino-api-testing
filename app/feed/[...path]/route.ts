import { ENDPOINTS, FEED_ORIGIN } from "@/lib/feed";
import samples from "@/lib/samples.json";

export const dynamic = "force-dynamic";

const fail = (status: number, error: string) =>
  Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

// Calls the provider from this server, so the server's IP is the one to whitelist.
export async function GET(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const path = "/api/" + (await params).path.join("/");
  const match = ENDPOINTS.find(([re]) => re.test(path));
  if (!match) return fail(404, "Not a documented endpoint");

  const query = new URL(req.url).searchParams;
  const useSample = query.get("sample") === "1";
  query.delete("sample");

  if (useSample) {
    const key = match[1] === "/api/betfair-result" ? `${match[1]}?${query.get("type")}` : match[1];
    const body = (samples as Record<string, unknown>)[key];
    return body ? Response.json(body) : fail(404, "The docs have no sample for this request");
  }

  try {
    const res = await fetch(`${FEED_ORIGIN}${path}${query.size ? `?${query}` : ""}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 401 || res.status === 403)
      return fail(res.status, "The provider refused this request. The match ID may be old, or this server may not be whitelisted.");
    const text = await res.text();
    try {
      return Response.json(JSON.parse(text), { status: res.status, headers: { "Cache-Control": "no-store" } });
    } catch {
      return fail(502, `The provider returned HTTP ${res.status} without JSON.`);
    }
  } catch {
    return fail(504, "The provider did not answer within 10 seconds.");
  }
}
