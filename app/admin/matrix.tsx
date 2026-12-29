"use client";

import { useRef, useState } from "react";
import { rowsOf } from "@/lib/feed";

type Json = any; // Provider payloads vary by game.
type State = "pass" | "none" | "fail";
type Cell = { state: State; ms: number; note: string };
type Row = { name: string; cells: Cell[] };
type Run = (path: string, check: (body: Json) => string | void) => Promise<{ cell: Cell; body?: Json }>;
type Group = { title: string; columns: string[]; listPath: string; test: (item: Json, run: Run) => Promise<Cell[]> };

const PARALLEL = 4; // Games tested at once. Kept low to stay polite to the provider.
const SLOW_MS = 2000;
const enc = encodeURIComponent;
const skipped = (note: string): Cell => ({ state: "none", ms: 0, note });
const winner = (r: Json) => String(r?.winner ?? r?.win ?? r?.result ?? "");
const needRows = (body: Json) => (rowsOf(body).length ? undefined : "Empty list");

/** Odds, recent results, then the newest round again on its own to compare the winner. */
const casino = (title: string, api: string, results: string, id: (t: Json) => string, round: (r: Json) => Json): Group => ({
  title,
  columns: ["Odds", "Recent results", "Round result matches"],
  listPath: `/${api}/tables`,
  test: async (table, run) => {
    const key = enc(id(table));
    const odds = await run(`/${api}/odds/${key}`, (b) => {
      const markets = b.data?.markets ?? b.data?.sub ?? b.data?.t2 ?? b.data; // Matka returns its draws directly.
      if (!Array.isArray(markets) || !markets.length) return "No markets right now";
    });
    const recent = await run(`/${api}/${results}/${key}`, needRows);
    const last = rowsOf(recent.body)[0];
    if (!last || round(last) == null) return [odds.cell, recent.cell, skipped("No round to compare")];
    const one = await run(`/${api}/result/${key}/${enc(round(last))}`, (b) => (b.data ? undefined : "No result returned"));
    if (one.cell.state === "pass" && winner(one.body.data) !== winner(last))
      one.cell = { ...one.cell, state: "fail", note: `Winner differs: list says ${winner(last)}, round says ${winner(one.body.data)}` };
    return [odds.cell, recent.cell, one.cell];
  },
});

const GROUPS: Group[] = [
  casino("Mac88", "mac88", "last-10-results", (t) => t.gameId, (r) => r.roundId),
  casino("Live casino", "diamond-casino", "results", (t) => t.gmid, (r) => r.mid),
  {
    title: "Virtual cricket",
    columns: ["Odds", "Score", "Recent results"],
    listPath: "/virtual-cricket/matches",
    test: async (m, run) => {
      const id = enc(m.gameId);
      return [
        (await run(`/virtual-cricket/odds/${id}`, (b) => (b.data?.markets?.length ? undefined : "No markets right now"))).cell,
        (await run(`/virtual-cricket/score/${id}`, (b) => (b.data ? undefined : "No score"))).cell,
        (await run(`/virtual-cricket/last-10-results/${id}`, needRows)).cell,
      ];
    },
  },
  {
    title: "Sports",
    columns: ["Match list", "Odds of one match", "Live score"],
    listPath: "/sports",
    test: async (sport, run) => {
      if (!sport.matches) return ["", "", ""].map(() => skipped("No events right now"));
      const list = await run(`/${enc(sport.route)}/matches`, needRows);
      const matches = rowsOf(list.body);
      const match = matches.find((m) => m.inPlay) ?? matches[0];
      if (!match) return [list.cell, skipped("No match to test"), skipped("No match to test")];
      const id = enc(match.gameId);
      const odds = await run(`/${enc(sport.route)}/odds?gameId=${id}`, (b) =>
        Object.values(b.data ?? {}).some((v) => Array.isArray(v) && v.length) ? undefined : "No markets right now");
      const score = sport.route === "cricket"
        ? (await run(`/score?eventId=${id}`, (b) => (b.result ? undefined : "No score"))).cell
        : skipped("Cricket only");
      return [list.cell, odds.cell, score];
    },
  },
];

const request = (signal: AbortSignal): Run => async (path, check) => {
  const start = performance.now();
  const done = (state: State, note: string, body?: Json) =>
    ({ cell: { state, note, ms: Math.round(performance.now() - start) }, body });
  try {
    const res = await fetch(`/feed${path}`, { signal, cache: "no-store" });
    const body = await res.json();
    if (!res.ok) return done("fail", `HTTP ${res.status}: ${body.error ?? body.message ?? body.msg ?? "error"}`);
    if (body.status === "FAILURE" || body.success === false) return done("none", body.message ?? body.msg ?? "No data");
    const problem = check(body);
    return problem ? done("none", problem, body) : done("pass", "OK", body);
  } catch (e) {
    if (signal.aborted) throw e;
    return done("fail", (e as Error).message);
  }
};

const nameOf = (i: Json) => String(i.eventName ?? i.gname ?? i.name ?? i.gameId ?? i.gmid).trim();
const label = (c: Cell) =>
  c.state === "pass" ? `${c.ms > SLOW_MS ? "Slow" : "OK"} ${c.ms} ms` : c.state === "none" ? "No data" : "Failed";
const at = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;

export default function Matrix() {
  const [picked, setPicked] = useState(() => GROUPS.map((g) => g.title));
  const [rows, setRows] = useState<Record<string, Row[]>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [total, setTotal] = useState(0);
  const [phase, setPhase] = useState<"idle" | "running" | "done" | "stopped">("idle");
  const [finishedAt, setFinishedAt] = useState("");
  const [problemsOnly, setProblemsOnly] = useState(false);
  const control = useRef<AbortController>(null);

  async function start() {
    const ctl = (control.current = new AbortController());
    const run = request(ctl.signal);
    setRows({}); setErrors({}); setTotal(0); setPhase("running");
    try {
      const groups = GROUPS.filter((g) => picked.includes(g.title));
      const jobs = (await Promise.all(groups.map(async (g) => {
        const { cell, body } = await run(g.listPath, needRows);
        if (cell.state !== "pass") setErrors((e) => ({ ...e, [g.title]: `Could not load the list. ${cell.note}` }));
        return rowsOf(body).map((item) => ({ g, item }));
      }))).flat();
      setTotal(jobs.length);
      let next = 0;
      await Promise.all(Array.from({ length: PARALLEL }, async () => {
        while (next < jobs.length) {
          const { g, item } = jobs[next++];
          const cells = await g.test(item, run);
          setRows((all) => ({ ...all, [g.title]: [...(all[g.title] ?? []), { name: nameOf(item), cells }] }));
        }
      }));
      setPhase("done");
    } catch {
      ctl.abort();
      setPhase("stopped");
    }
    setFinishedAt(new Date().toLocaleString());
  }

  function downloadCsv() {
    // The leading quote stops spreadsheets from running a name as a formula.
    const field = (v: string | number) => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
    const lines = GROUPS.flatMap((g) => (rows[g.title] ?? []).flatMap((r) =>
      r.cells.map((c, i) => [g.title, r.name, g.columns[i], c.state, c.ms, c.note].map(field).join(","))));
    const url = URL.createObjectURL(new Blob([["group,game,check,state,ms,note", ...lines].join("\n")], { type: "text/csv" }));
    Object.assign(document.createElement("a"), { href: url, download: "api-matrix.csv" }).click();
    URL.revokeObjectURL(url);
  }

  const all = Object.values(rows).flat();
  const cells = all.flatMap((r) => r.cells);
  const count = (s: State) => cells.filter((c) => c.state === s).length;
  const times = cells.map((c) => c.ms).filter(Boolean).sort((a, b) => a - b);
  const running = phase === "running";

  return <>
    <header>
      <h1>API test panel</h1>
      <a href="/">Open the games page</a>
      <form method="post" action="/admin/login"><button>Sign out</button></form>
    </header>
    <main>
      <section className="panel row">
        {GROUPS.map((g) => <label key={g.title}><input type="checkbox" disabled={running} checked={picked.includes(g.title)}
          onChange={(e) => setPicked(e.target.checked ? [...picked, g.title] : picked.filter((t) => t !== g.title))} /> {g.title}</label>)}
        {running ? <button onClick={() => control.current?.abort()}>Stop</button>
          : <button aria-pressed="true" disabled={!picked.length} onClick={start}>Run tests</button>}
        <button disabled={running || !cells.length} onClick={downloadCsv}>Download CSV</button>
      </section>

      {phase === "idle" ? <p className="dim">Tests every listed game with live calls through this server. A full run makes several hundred requests.</p>
        : <section className="panel" aria-live="polite">
          <div className="row">
            <strong>{running ? "Running" : phase === "done" ? "Finished" : "Stopped"}: {all.length} of {total} games</strong>
            <span className="ok">{count("pass")} passed</span>
            <span className={count("fail") ? "bad" : "dim"}>{count("fail")} failed</span>
            <span className="dim">{count("none")} no data</span>
            <span>Typical {at(times, 0.5)} ms</span><span>95% under {at(times, 0.95)} ms</span><span>Slowest {times.at(-1) ?? 0} ms</span>
          </div>
          {!running && <p className="dim">{finishedAt}. “No data” means the provider answered but had nothing for that game, for example before a match starts.</p>}
          <label><input type="checkbox" checked={problemsOnly} onChange={(e) => setProblemsOnly(e.target.checked)} /> Show only failed or slow games</label>
        </section>}

      {GROUPS.map((g) => {
        const list = (rows[g.title] ?? []).filter((r) => !problemsOnly || r.cells.some((c) => c.state === "fail" || c.ms > SLOW_MS));
        if (!errors[g.title] && !rows[g.title]) return null;
        return <section className="panel" key={g.title}>
          <h3>{g.title}</h3>
          {errors[g.title] && <p className="bad">{errors[g.title]}</p>}
          {list.length ? <table className="matrix">
            <thead><tr><th>Game</th>{g.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>{list.map((r, i) => <tr key={i}><td>{r.name}</td>{r.cells.map((c, j) =>
              <td key={j} className={c.state === "fail" ? "bad" : c.state === "none" ? "dim" : "ok"}>
                {label(c)}{c.state !== "pass" && <small>{c.note}</small>}</td>)}</tr>)}</tbody>
          </table> : !errors[g.title] && <p className="dim">Nothing failed or slow here.</p>}
        </section>;
      })}
    </main>
  </>;
}
