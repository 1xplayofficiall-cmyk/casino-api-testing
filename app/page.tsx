"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { FEED_ORIGIN, rowsOf } from "@/lib/feed";

type Json = any; // Provider payloads vary by table, so they are read defensively.
type Feed = { data?: Json; error?: string };
type Item = { id: string; name: string; note?: string; raw: Json };

const SampleMode = createContext(false);
const feedUrl = (path: string, sample: boolean) =>
  "/feed" + path + (sample ? (path.includes("?") ? "&" : "?") + "sample=1" : "");
const list = (v: Json): Json[] => (Array.isArray(v) ? v : Array.isArray(v?.data) ? v.data : []);
const enc = encodeURIComponent;

/** Loads a feed and refreshes it. Waits for each reply, and pauses in hidden tabs. */
function useFeed(path: string | null, everyMs = 0): Feed {
  const sample = useContext(SampleMode);
  const [state, setState] = useState<Feed & { key?: string }>({});
  const key = path && feedUrl(path, sample);
  useEffect(() => {
    if (!key) return;
    const ctl = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      let delay = everyMs;
      if (!document.hidden) {
        try {
          const res = await fetch(key, { signal: ctl.signal });
          const body = await res.json();
          if (!res.ok) throw new Error(body.error ?? body.message ?? `HTTP ${res.status}`);
          if (body?.status === "FAILURE" || body?.success === false) throw new Error(body.message ?? "No data available");
          setState({ key, data: body });
        } catch (e) {
          if (ctl.signal.aborted) return;
          setState({ key, error: (e as Error).message });
          delay = Math.max(everyMs, 10_000);
        }
      }
      if (everyMs && !ctl.signal.aborted) timer = setTimeout(load, delay);
    };
    load();
    return () => { ctl.abort(); clearTimeout(timer); };
  }, [key, everyMs]);
  return state.key === key ? state : {};
}

function Status({ feed }: { feed: Feed }) {
  if (feed.error) return <p className="bad">{feed.error}</p>;
  return feed.data ? null : <p className="dim">Loading…</p>;
}

function Raw({ data }: { data: Json }) {
  return data ? <details><summary>Raw response</summary><pre>{JSON.stringify(data, null, 2)}</pre></details> : null;
}

function Embed({ src, title }: { src: string; title: string }) {
  const sample = useContext(SampleMode);
  if (sample) return <div className="video">Video needs live mode and a whitelisted domain.</div>;
  return <iframe key={src} className="video" src={FEED_ORIGIN + src} title={title} allow="autoplay; fullscreen" allowFullScreen />;
}

const SUITS: Record<string, string> = { S: "♠", H: "♥", D: "♦", C: "♣" };
function Card({ card }: { card: Json }) {
  const text = typeof card === "string" ? card : `${card?.rank ?? ""}${card?.suit?.[0] ?? ""}`;
  const m = /^(10|[2-9AJQK]|ace|king|queen|jack)([SHDC])\2?$/i.exec(text);
  if (!m) return <span className="card">{text === "1" || !text ? "?" : text}</span>;
  const suit = m[2].toUpperCase();
  const rank = m[1].length > 2 ? m[1][0].toUpperCase() : m[1].toUpperCase();
  return <span className={`card ${"HD".includes(suit) ? "red" : ""}`}>{rank}{SUITS[suit]}</span>;
}

function Cards({ data }: { data: Json }) {
  const source = data?.cards ?? data?.card;
  const groups: [string, Json[]][] = Object.entries(data ?? {})
    .filter(([k, v]) => /^player\w+Cards$/.test(k) && Array.isArray(v) && v.length)
    .map(([k, v]) => [k.replace(/^player(\w+)Cards$/, "Player $1"), v as Json[]]);
  const flat = typeof source === "string" ? source.split(/[,|]/) : Array.isArray(source) ? source : [];
  if (flat.length) groups.push(["Cards", flat]);
  return <div className="row">{groups.map(([name, cards]) => (
    <div key={name}><div className="dim">{name}</div>{cards.map((c, i) => <Card key={i} card={c} />)}</div>
  ))}</div>;
}

/** Super Over style runners list prices as odds: [{ otype: "back", oname: "back1", odds, size }]. */
const nested = (r: Json, type: string) => list(r.odds).find((o) => o.otype === type && Number(o.odds));
const runnerName = (r: Json) => r.rname ?? r.runnerName ?? r.name ?? r.nat ?? r.nation;

/** Collects every runner list in a payload, whichever field the provider nests it in. */
function findMarkets(node: Json, name = "Odds"): { name: string; status?: string; rows: Json[] }[] {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) {
    const isRunner = (r: Json) => r && typeof r === "object" && runnerName(r) != null &&
      ["b1", "l1", "back", "lay", "rate", "b", "l", "backPrices", "layPrices", "odds"].some((k) => k in r);
    return node.length && node.every(isRunner) ? [{ name, rows: node }] : node.flatMap((n) => findMarkets(n, name));
  }
  const label = node.market ?? node.marketName ?? (node.mname === "FANCY_ODDS" ? `Fancy: ${node.gtype}` : node.mname) ?? name;
  // Virtual cricket repeats its main market in `runners`; the full set is in `markets`.
  const skipRunners = Array.isArray(node.markets) && node.markets.length > 0;
  return Object.entries(node)
    .filter(([k]) => !(skipRunners && k === "runners"))
    .flatMap(([, v]) => findMarkets(v, label))
    .map((m) => ({ ...m, status: m.status ?? node.mstatus ?? node.status }));
}

const Price = ({ kind, price, size }: { kind: "b" | "l"; price: Json; size: Json }) => (
  <td className={kind}>{Number(price) ? price : "–"}{Number(price) && Number(size) ? <small>{size}</small> : null}</td>
);

function Markets({ data }: { data: Json }) {
  const markets = findMarkets(data);
  if (!markets.length) return <p className="dim">No open markets in this response.</p>;
  return <>{markets.map((m, i) => (
    <section className="panel" key={i}>
      <h3>{m.name} <span className="dim">{m.status}</span></h3>
      <table>
        <thead><tr><th>Selection</th><th>Back</th><th>Lay</th></tr></thead>
        <tbody>{m.rows.map((r, j) => (
          <tr key={j}>
            <td>{runnerName(r)}{r.line != null && ` ${r.line}`}
              {/SUSPEND|CLOSED/i.test(r.status ?? r.gstatus ?? "") && <small className="bad">Suspended</small>}
              {r.remark && <small className="dim">{r.remark}</small>}</td>
            <Price kind="b" price={r.b1 ?? r.back?.price ?? r.backPrices?.[0]?.price ?? nested(r, "back")?.odds ?? r.rate ?? r.b} size={r.bs1 ?? r.back?.size ?? r.backPrices?.[0]?.size ?? nested(r, "back")?.size ?? r.bs} />
            <Price kind="l" price={r.l1 ?? r.lay?.price ?? r.layPrices?.[0]?.price ?? nested(r, "lay")?.odds ?? r.l} size={r.ls1 ?? r.lay?.size ?? r.layPrices?.[0]?.size ?? nested(r, "lay")?.size ?? r.ls} />
          </tr>
        ))}</tbody>
      </table>
    </section>
  ))}</>;
}

function Results({ path, detail }: { path: string; detail: (round: string) => string }) {
  const [round, setRound] = useState<string | null>(null);
  const feed = useFeed(path, 10_000);
  const one = useFeed(round && detail(round));
  const raw = feed.data?.data;
  const rows = list(Array.isArray(raw) ? raw : raw?.res ?? raw);
  return (
    <section className="panel">
      <h3>Recent results</h3>
      <Status feed={feed} />
      <div className="row">{rows.map((r, i) => {
        const id = String(r.roundId ?? r.mid ?? r.gameId ?? "");
        return <button key={id || i} aria-pressed={round === id} disabled={!id} onClick={() => setRound(id)}>
          {r.winner ?? r.winnat ?? r.result ?? r.win ?? r.status ?? "No winner given"}{r.eventName && <small className="dim"> {r.eventName}</small>}
        </button>;
      })}</div>
      {feed.data && !rows.length && <p className="dim">No results yet.</p>}
      {round && <>
        <p className="dim">Round {round}</p><Status feed={one} />
        <Cards data={one.data?.data?.popupData?.t1 ?? { cards: one.data?.data?.winningCards }} />
        {one.data && <pre>{JSON.stringify(one.data.data, null, 2)}</pre>}
      </>}
    </section>
  );
}

/** Mac88 sends the betting time once per round, so count down between updates. */
function Countdown({ seconds, since }: { seconds: number; since?: number }) {
  const [start] = useState(() => since ?? Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  const left = seconds - Math.floor((now - start) / 1000);
  return <strong>{Math.min(seconds, Math.max(0, left))}s left</strong>;
}

function CasinoGame({ kind, item }: { kind: "mac88" | "diamond-casino"; item: Item }) {
  const id = enc(item.id);
  const odds = useFeed(`/${kind}/odds/${id}`, 1500);
  const raw = odds.data?.data;
  const d = raw?.t1 ? { ...raw.t1, mid: raw.t1.gmid, markets: raw.t2 } : raw; // Super Over style games nest these.
  const stream = enc(item.raw.streamId ?? "");
  const time = d?.timeToBet ?? d?.timeRemaining ?? d?.lt;
  return <>
    <h2>{item.name}</h2>
    <Embed title={item.name} src={kind === "mac88" ? `/api/mac88/tv?id=${stream}` : `/api/diamond-casino/tv?streamId=${stream}&gmId=${id}`} />
    <section className="panel">
      <Status feed={odds} />
      {d && <div className="row">
        <span>Round {d.roundId ?? d.mid ?? "unknown"}</span><span>{d.roundStatus ?? d.status}</span>
        {time != null && <Countdown key={`${d.roundId ?? d.mid}-${time}`} seconds={Number(time)} since={d.eventTS} />}
      </div>}
      <Cards data={d} /><Raw data={odds.data} />
    </section>
    {d && <Markets data={d} />}
    <Results path={kind === "mac88" ? `/mac88/last-10-results/${id}` : `/diamond-casino/results/${id}`} detail={(r) => `/${kind}/result/${id}/${enc(r)}`} />
  </>;
}

function VirtualGame({ item }: { item: Item }) {
  const id = enc(item.id);
  const odds = useFeed(`/virtual-cricket/odds/${id}`, 1500);
  const score = useFeed(`/virtual-cricket/score/${id}`, 2000);
  const s = score.data?.data;
  return <>
    <h2>{item.name}</h2>
    <Embed title={item.name} src={`/api/virtual-cricket/tv?id=${id}`} />
    <section className="panel"><h3>Score</h3><Status feed={score} />
      {list(s?.teams).map((t) => <div key={t.name}>{t.name}: <strong>{t.scoreText}</strong> {t.batting && <span className="ok">batting</span>}</div>)}
      {s && <p className="dim">Last balls: {list(s.lastBalls).join(" ")}</p>}
    </section>
    <Status feed={odds} />{odds.data && <Markets data={odds.data.data} />}
    <Raw data={odds.data} />
    <Results path={`/virtual-cricket/last-10-results/${id}`} detail={(r) => `/virtual-cricket/result/${enc(r)}/${enc(r)}`} />
  </>;
}

const VIEWS = { tv: "TV 1", tv2: "TV 2", scorecard: "Scorecard 1", "diamond-scorecard": "Scorecard 2" };
function SportsGame({ item, sport }: { item: Item; sport: string }) {
  const [view, setView] = useState<keyof typeof VIEWS>("tv");
  const id = enc(item.id);
  const odds = useFeed(`/${sport}/odds?gameId=${id}`, 1500);
  const score = useFeed(sport === "cricket" ? `/score?eventId=${id}` : null, 2000);
  const stats = score.data?.result?.stats;
  const name = sport === "soccer" ? "football" : sport;
  return <>
    <h2>{item.name}</h2>
    <div className="row">{Object.entries(VIEWS).map(([k, label]) =>
      <button key={k} aria-pressed={view === k} onClick={() => setView(k as keyof typeof VIEWS)}>{label}</button>)}</div>
    <Embed title={VIEWS[view]} src={`/api/${view}?eventId=${id}${view === "diamond-scorecard" ? "&theme=dark" : `&sport=${name}`}`} />
    {sport === "cricket" && <section className="panel"><h3>Live score</h3><Status feed={score} />
      {stats && <><strong>{stats.battingTeam?.name} {stats.battingTeam?.score}/{stats.battingTeam?.wickets} ({stats.battingTeam?.overs})</strong>
        <p className="dim">{stats.commentary}</p></>}<Raw data={score.data} /></section>}
    <Status feed={odds} />{odds.data && <Markets data={odds.data.data} />}<Raw data={odds.data} />
  </>;
}

const CHECKS = [
  "/sports", "/cricket/matches", "/cricket/odds?gameId=34157557", "/betfair-result?marketId=1.241309100&type=match_odds",
  "/betfair-result?marketId=34151447&type=bookmaker", "/betfair-result?marketId=643743402469_305&type=new_fancy",
  "/score?eventId=661123263", "/score2?eventId=661123263", "/mac88/tables", "/mac88/odds/AGXTTP101",
  "/mac88/last-10-results/AGXTTP101", "/mac88/result/AGXTTP101/260902123455", "/diamond-casino/tables",
  "/diamond-casino/odds/teen20", "/diamond-casino/results/teen20", "/diamond-casino/result/teen20/102261112193119",
  "/virtual-cricket/matches", "/virtual-cricket/odds/540464203", "/virtual-cricket/score/899490185",
  "/virtual-cricket/last-10-results/540464203", "/virtual-cricket/result/540464203/540464203",
];
function Check({ path }: { path: string }) {
  const feed = useFeed(path);
  return <tr><td>/api{path}</td><td className={feed.error ? "bad" : "ok"}>{feed.error ?? (feed.data ? "OK" : "…")}</td></tr>;
}

const TABS = { mac88: "Mac88", "diamond-casino": "Live casino", "virtual-cricket": "Virtual cricket", sports: "Sports", check: "API check" };
type Tab = keyof typeof TABS;

function Browser({ tab }: { tab: Exclude<Tab, "check"> }) {
  const [sport, setSport] = useState("cricket");
  const [picked, setPicked] = useState<string | null>(null);
  const sports = useFeed(tab === "sports" ? "/sports" : null);
  const feed = useFeed(tab === "sports" ? `/${sport}/matches` : tab === "virtual-cricket" ? "/virtual-cricket/matches" : `/${tab}/tables`, 30_000);
  const items: Item[] = rowsOf(feed.data).map((r) => ({
    id: String(r.gameId ?? r.gmid ?? r.eventId),
    name: String(r.eventName ?? r.gname ?? r.name ?? r.gameId).trim(),
    note: [r.inPlay && "In play", r.seriesName ?? r.category].filter(Boolean).join(" · "),
    raw: r,
  }));
  const item = items.find((i) => i.id === picked) ?? items[0];
  const routes = list(sports.data?.data);
  return (
    <div className="shell">
      <aside>
        {tab === "sports" && <select aria-label="Sport" value={sport} onChange={(e) => { setSport(e.target.value); setPicked(null); }}>
          {routes.length ? routes.map((s) => <option key={s.route} value={s.route} disabled={s.allowed === false}>{s.name} ({s.matches})</option>) : <option value="cricket">Cricket</option>}
        </select>}
        <Status feed={feed} />
        {feed.data && !items.length && <p className="dim">Nothing listed right now.</p>}
        {items.map((i) => <button key={i.id} aria-pressed={i.id === item?.id} onClick={() => setPicked(i.id)}>{i.name}{i.note && <small>{i.note}</small>}</button>)}
      </aside>
      <main>
        {!item ? <p className="dim">Pick a game once the list has loaded.</p>
          : tab === "sports" ? <SportsGame key={sport + item.id} item={item} sport={sport} />
          : tab === "virtual-cricket" ? <VirtualGame key={item.id} item={item} />
          : <CasinoGame key={item.id} kind={tab} item={item} />}
      </main>
    </div>
  );
}

export default function Page() {
  const [tab, setTab] = useState<Tab>("mac88");
  const [sample, setSample] = useState(false);
  return (
    <SampleMode.Provider value={sample}>
      <header>
        <h1>Arcadeapify feed tester</h1>
        <nav>{Object.entries(TABS).map(([k, label]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k as Tab)}>{label}</button>)}</nav>
        <button aria-pressed={sample} onClick={() => setSample(!sample)}>Sample data</button>
      </header>
      {sample && <div className="banner">Sample data: fixed example responses from the docs, not live games.</div>}
      {tab === "check"
        ? <main key={String(sample)}><section className="panel"><h3>JSON endpoints, called from this server</h3>
            <p className="dim">These use old example IDs from the docs, so some rows fail even when access works.</p>
            <table><tbody>{CHECKS.map((p) => <Check key={p} path={p} />)}</tbody></table></section></main>
        : <Browser key={tab + sample} tab={tab} />}
    </SampleMode.Provider>
  );
}
