import { render } from "preact";
import { useCallback, useEffect, useState } from "preact/hooks";
import { formatCost } from "../../src/core/money";
import { health as getHealth, listChecks, type CheckRow, type Health, type Totals } from "./api";
import { CheckPage } from "./Check";
import { Costs } from "./Costs";
import { Inbox } from "./Inbox";
import { useRun } from "./store";
import { Mark } from "./ui";
import "./styles.css";

const route = () => (location.hash || "#/").replace(/^#/, "");

function App() {
  const [path, setPath] = useState(route());
  const [health, setHealth] = useState<Health | null>(null);
  const [checks, setChecks] = useState<CheckRow[] | null>(null);
  const [totals, setTotals] = useState<Totals | null>(null);
  const run = useRun();

  useEffect(() => {
    let last = route();
    const on = () => {
      const next = route();
      // A finished run swaps #/check/run for its saved id: same screen, keep the scroll position.
      if (!(last === "/check/run" && next.startsWith("/check/"))) window.scrollTo(0, 0);
      last = next;
      setPath(next);
    };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  const refresh = useCallback(() => {
    listChecks().then((r) => { setChecks(r.checks); setTotals(r.totals); }).catch(() => setChecks([]));
  }, []);
  useEffect(() => { getHealth().then(setHealth).catch(() => setHealth(null)); refresh(); }, []);

  const go = (h: string) => { if (location.hash === h) setPath(route()); else location.hash = h; };
  const checkId = path.startsWith("/check/") ? path.slice(7) : null;
  const current = checkId && checkId !== "run" ? checks?.find((c) => c.id === checkId) : null;
  const crumbName = checkId === "run" ? run?.filename : current ? `${current.invoice_number ?? current.filename} · ${current.supplier ?? ""}` : null;
  const live = Boolean(health?.live);

  return (
    <>
      <header class="top">
        <a class="brand" href="#/" aria-label="Ledgerline home"><Mark />Ledgerline</a>
        <nav class="nav" aria-label="Main">
          <a href="#/" aria-current={path === "/" || checkId ? "page" : undefined}>Payables</a>
          <a href="#/costs" aria-current={path === "/costs" ? "page" : undefined}>Costs</a>
        </nav>
        {crumbName && <div class="crumb">› <b>{crumbName}</b></div>}
        <div class="meter">
          <span class="opt">Checked <span class="n">{totals?.invoices ?? 0}</span></span>
          <span class="opt">auto-cleared <span class="n">{totals?.autoCleared ?? 0}</span></span>
          <span>AI spend <span class="n">{formatCost(totals?.costMicros ?? 0)}</span></span>
          <span class={`mode ${live ? "live" : ""}`} title={live
            ? "Live: invoices are read by Sarvam Document AI and costs are measured per call."
            : "Demo: the Sarvam key is not set yet. The four samples replay responses in Sarvam's exact format; costs show Sarvam list price."}>
            <i />{live ? "Live · Sarvam" : "Demo mode"}
          </span>
        </div>
      </header>
      <main>
        {checkId ? <CheckPage id={checkId} live={live} onChange={refresh} />
          : path === "/costs" ? <Costs checks={checks} totals={totals} />
          : <Inbox checks={checks} health={health} go={go} onChange={refresh} />}
      </main>
    </>
  );
}

render(<App />, document.getElementById("app")!);
