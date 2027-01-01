"use client";
import { useEffect, useRef, useState } from "react";
import { locate } from "@/lib/geography";
import { opportunities, type Lane, type BriefData, type Stats } from "@/lib/buyer";
import { type Listing } from "@/lib/listings";
import { dateLabel, fetchListings, kr, listingKey, million, reportFor } from "./model";
import { useWorkspace } from "./session";
import { Icon, IconButton } from "./ui";
import { Harbour } from "./harbour";
import { Margin } from "./offer";
import { cashFlow } from "./finance";
import { Assumptions } from "./cost";
import { SearchEditor } from "./search-editor";
import { reserveFor } from "./brf";
import styles from "./brief.module.css";

type Row = ReturnType<typeof opportunities>[number];
type Tab = Lane | "tracker";
const tabs: Record<Tab, string> = {
  review: "Review",
  watch: "Watch",
  unpriced: "No ask",
  tracker: "Tracker",
};
function Score({ stats, label }: { stats: Stats; label: string }) {
  const money = (v: number | null) => (v == null ? "—" : kr(Math.round(v)));
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>{stats.n}</td>
      <td>{money(stats.mae)}</td>
      <td>{money(stats.referenceMae)}</td>
      <td>{money(stats.candidateMae)}</td>
      <td>{stats.n ? stats.high : "—"}</td>
    </tr>
  );
}
function Tracker({ data }: { data: BriefData }) {
  const s = data.summary;
  const [profile, filter] = useState(false);
  const results = profile ? s.profile : s;
  return (
    <section className={styles.log} aria-label="Prediction tracker">
      <div>
        <div className="eyebrow">Forward test　/　Stockholm</div>
        <h2>{s.settled ? s.settled + " verified results" : "Waiting for the first sale."}</h2>
        <p>
          {s.tracked} homes tracked · {s.pending} pending · {s.excluded} excluded
        </p>
        <p>
          Of {s.active} active homes, {s.priced} have a verified ask. Each listing keeps its first
          independent prediction. The second series starts when EVI first sees a verified ask. Price
          changes never rewrite either forecast.
        </p>
        <p>
          Only confirmed sales after the forecast day count. EVI checks local imports every 15
          minutes while running. A missing listing alone never counts as a sale.
        </p>
      </div>
      <div>
        <div className="toggle">
          <button aria-pressed={!profile} onClick={() => filter(false)}>
            All tracked
          </button>
          <button aria-pressed={profile} onClick={() => filter(true)}>
            Search profile
          </button>
        </div>
        <div className={styles.table} tabIndex={0} role="region" aria-label="Forecast results">
          <table>
            <caption>Mean absolute error · kr</caption>
            <thead>
              <tr>
                <th scope="col">Model</th>
                <th scope="col">Sales</th>
                <th scope="col">Served</th>
                <th scope="col">v1</th>
                <th scope="col">v2</th>
                <th scope="col">High misses</th>
              </tr>
            </thead>
            <tbody>
              <Score stats={results.independent} label="Independent" />
              <Score stats={results.listed} label="With ask" />
              {profile && (
                <>
                  <Score stats={s.profileGap} label="With ask · flagged" />
                  <Score stats={s.profileOther} label="With ask · other" />
                </>
              )}
            </tbody>
          </table>
        </div>
        <p>
          High misses count served estimates over 500,000 kr above sale price. Dashes mean there are
          no eligible outcomes yet.
        </p>
        {profile && (
          <p>
            The original search covers 6–9 M kr asks, 50–75 m², two or more rooms and floor 1+ in
            inner Stockholm. Changing the brief leaves this benchmark fixed. Flagged homes have an
            independent estimate at least 500,000 kr above the listing-aware estimate when first
            priced.
          </p>
        )}
      </div>
    </section>
  );
}

function Reason({ row: r }: { row: Row }) {
  if (r.flag)
    return (
      <>
        Independent value is {kr(r.independent.price - (r.listed?.price ?? 0))} higher. Check
        condition and BRF finances.
      </>
    );
  if (r.weak) return <>Confirm the location before relying on nearby prices.</>;
  if (r.ask == null)
    return (
      <>
        {r.home.stage === "Bidding"
          ? "Bidding underway. Verify the opening price."
          : "Ask the agent for a price indication."}{" "}
        {r.independent.price > r.limit ? "Estimate above your limit." : ""}
      </>
    );
  if (r.lane === "watch")
    return (
      <>
        {r.ask > r.target
          ? "Needs a cut of " + kr(r.ask - r.target) + " to reach target."
          : "Above your search range."}
      </>
    );
  if (r.listed && r.headroom < 0)
    return <>The listed estimate runs {kr(-r.headroom)} above target.</>;
  if (r.independent.confidence === "low")
    return <>Low v1 confidence. Check condition and recent sales.</>;
  return <>Ask and listed estimate both meet your target.</>;
}
function Detail({ row: r, open, busy }: { row: Row; open: () => void; busy: boolean }) {
  const { plan } = useWorkspace();
  const price = r.listed?.price ?? r.independent.price;
  const cost = cashFlow(price, r.home.input.monthly_fee, plan);
  const low = Math.min(price, r.independent.price, r.ask ?? price, r.target);
  const high = Math.max(price, r.independent.price, r.ask ?? price, r.target);
  const span = Math.max(500000, high - low);
  const at = (p: number) => 50 + (84 * (p - (high + low) / 2)) / span + "%";
  return (
    <section className={styles.detail} aria-label="Price comparison">
      <div>
        <div className={styles.line} aria-hidden="true">
          <i style={{ left: at(r.target) }} />
          <b style={{ left: at(r.independent.price) }} />
          {r.ask != null && <em style={{ left: at(r.ask) }} />}
          {r.listed && <span style={{ left: at(price) }} />}
        </div>
        <dl className={styles.legend}>
          <div>
            <dt>Ask</dt>
            <dd>{r.ask == null ? "Unknown" : kr(r.ask)}</dd>
          </div>
          <div>
            <dt>Independent</dt>
            <dd>{kr(r.independent.price)}</dd>
          </div>
          <div>
            <dt>With ask</dt>
            <dd>{r.listed ? kr(price) : "—"}</dd>
          </div>
          <div>
            <dt>Target</dt>
            <dd>{kr(r.target)}</dd>
          </div>
        </dl>
        <p>
          First seen{" "}
          {new Date(r.firstSeen).toLocaleDateString("en-GB", {
            timeZone: "Europe/Stockholm",
            month: "short",
            day: "numeric",
            year: "numeric",
          })}{" "}
          · {r.home.stage} ·{" "}
          {r.independent.primary === "candidate" ? "v2 independent trial" : "v1 independent"}
        </p>
      </div>
      <div>
        <h3>
          {kr(Math.round(cost.total ?? cost.subtotal))}
          {cost.total == null ? " + fee" : ""} / month
        </h3>
        <p>
          First payment at the {r.listed ? "listed" : "independent"} estimate, with {plan.deposit}%
          down, {plan.rate}% interest and {plan.amortisation}% amortisation.{" "}
          {cost.total == null ? "Monthly fee unknown." : "Includes the association fee."}
        </p>
        <p>
          {r.reserve > 0 ? kr(r.reserve) + " reserved for renovation. " : ""}
          {r.home.viewing
            ? "Viewing · " + r.home.viewing
            : "Confirm availability and viewing times."}
        </p>
        <button className="primary" onClick={open} disabled={busy}>
          Open report <Icon name="arrow" />
        </button>
      </div>
    </section>
  );
}
export function Brief() {
  const { query, setQuery, plan, margin, saved, save, open } = useWorkspace();
  const [data, load] = useState<BriefData>();
  const [failed, fail] = useState(false);
  const [refresh, scan] = useState(0);
  const [tab, choose] = useState<Tab>("review");
  const [district, area] = useState("");
  const [expanded, expand] = useState("");
  const [visible, more] = useState(8);
  const [busy, mark] = useState("");
  const [error, warn] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    const c = new AbortController();
    void fetchListings<BriefData>({ brief: true }, c.signal)
      .then((result) => {
        if (!c.signal.aborted) {
          load(result);
          fail(false);
        }
      })
      .catch(() => {
        if (!c.signal.aborted) fail(true);
      });
    return () => {
      c.abort();
      controller.current?.abort();
    };
  }, [refresh]);
  async function select(home: Listing, bookmark = false) {
    const key = listingKey(home),
      cached = saved.find((r) => r.key === key);
    if (cached) {
      if (bookmark) save(cached);
      else open(cached);
      return;
    }
    const c = new AbortController();
    controller.current = c;
    mark(key);
    warn("");
    try {
      const report = await reportFor(home, c.signal);
      if (!c.signal.aborted) {
        if (!report.estimates.no_list_price) warn("The estimate is unavailable. Try again.");
        else if (bookmark) save(report);
        else open(report);
      }
    } catch {
      if (!c.signal.aborted) warn("Couldn’t open this report. Please try again.");
    } finally {
      mark("");
    }
  }
  function reset() {
    expand("");
    more(8);
  }
  if (failed)
    return (
      <section className="quietEmpty">
        <h2>The brief is unavailable.</h2>
        <p>The local forecasts and listing snapshot could not be verified together.</p>
        <button className="link" onClick={() => scan(refresh + 1)}>
          Try again
        </button>
      </section>
    );
  if (!data)
    return (
      <section className="quietEmpty" role="status">
        Reading the forecast log…
      </section>
    );
  const all = opportunities(
    data.homes,
    query.criteria,
    plan.ceiling,
    margin,
    (h) => reserveFor(listingKey(h)) ?? 0,
  );
  const districts = Array.from(new Set(all.map(({ home }) => locate(home.input).district)))
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, "sv"));
  const entries = district
    ? all.filter(({ home }) => locate(home.input).district === district)
    : all;
  const rows = entries.filter((item) => item.lane === tab);
  const count = entries.filter((r) => r.cut > 0).length;
  const refreshed = new Date(data.capturedAt).toLocaleString("en-GB", {
    timeZone: "Europe/Stockholm",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <section className={"explore " + styles.brief}>
      <div className="folioHeading">
        <div>
          <div className="eyebrow">Stockholm　/　{dateLabel(data.snapshotDate)}</div>
          <h1>Buyer’s brief</h1>
        </div>
        <Harbour variant={1} />
        <div className="asOf">
          <button onClick={() => scan(refresh + 1)} title="Reload the local forecast log">
            Checked {refreshed} · Reload
          </button>
        </div>
      </div>
      <div className={styles.tabs} role="group" aria-label="Brief views">
        {(Object.keys(tabs) as Tab[]).map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              choose(t);
              reset();
            }}
          >
            {tabs[t]}{" "}
            <small>
              {t === "tracker" ? data.summary.tracked : entries.filter((r) => r.lane === t).length}
            </small>
          </button>
        ))}
      </div>
      {tab === "tracker" ? (
        <Tracker data={data} />
      ) : (
        <>
          <div className={styles.settings}>
            <SearchEditor
              criteria={query.criteria}
              apply={(criteria) => {
                setQuery({ ...query, criteria, page: 1 });
                area("");
                reset();
              }}
            />
            <Assumptions label={million(plan.ceiling, 1) + " M kr ceiling"} />
          </div>
          <div className={styles.statement}>
            <div>
              <h2>
                {tab === "review"
                  ? "Within target at asking"
                  : tab === "watch"
                    ? "Worth a look if prices fall"
                    : "Start with the independent estimate"}
              </h2>
              <p>
                {tab === "review"
                  ? "Ranked by the gap between your target and the listing-aware estimate. Homes with a weak location match or an independent estimate at least 500,000 kr higher than the listed estimate come last."
                  : tab === "watch"
                    ? "These asks exceed your target or search maximum. Check the price gap before booking a viewing."
                    : "These homes fit your price range by estimate only. A displayed bid never substitutes for the ask."}
              </p>
            </div>
            <div>
              <Margin />
              <p>Targets respect your ceiling and renovation reserves.</p>
            </div>
          </div>
          <div className={styles.filter}>
            <label>
              <Icon name="pin" size={15} />
              <select
                aria-label="Filter brief by district"
                value={district}
                onChange={(event) => {
                  area(event.target.value);
                  reset();
                }}
              >
                <option value="">All districts</option>
                {districts.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
            <span role="status">
              {rows.length} homes · {count} price cuts across views
            </span>
          </div>
          {error && <p role="alert">{error}</p>}
          {rows.length === 0 ? (
            <div className="quietEmpty">
              <h3>No homes in this view.</h3>
              <p>Try a different district, adjust your search or change the discount.</p>
            </div>
          ) : (
            <>
              <div className={styles.head} aria-hidden="true">
                <span>Home</span>
                <span>Ask</span>
                <span>Independent</span>
                <span>Target</span>
                <span>What to check</span>
              </div>
              {rows.slice(0, visible).map((r) => {
                const h = r.home,
                  key = listingKey(h),
                  current = expanded === key,
                  pinned = saved.some((x) => x.key === key);
                return (
                  <div key={key} className={styles.entry}>
                    <div className={styles.shell}>
                      <IconButton
                        icon="book"
                        label={(pinned ? "Remove " : "Save ") + h.name}
                        filled={pinned}
                        onClick={() => void select(h, true)}
                        disabled={!!busy}
                      />
                      <button
                        className={styles.row}
                        aria-expanded={current}
                        onClick={() => expand(current ? "" : key)}
                      >
                        <span className={styles.address}>
                          <b>{h.name}</b>
                          <small>
                            {locate(h.input).key} · {h.input.living_area} m² · {h.input.rooms} rooms
                            {h.input.floor && " · Floor " + h.input.floor}
                          </small>
                        </span>
                        <span>
                          <small>Ask</small>
                          {r.ask == null ? "—" : million(r.ask) + " M"}
                          {r.cut > 0 && <em>↓ {kr(r.cut)}</em>}
                        </span>
                        <span>
                          <small>Independent</small>
                          {million(r.independent.price)} M
                        </span>
                        <span className={styles.target}>
                          <small>Target</small>
                          {million(r.target)} M
                        </span>
                        <span className={styles.reason}>
                          <Reason row={r} />
                        </span>
                        <Icon name={current ? "minus" : "plus"} />
                      </button>
                    </div>
                    {current && <Detail row={r} busy={!!busy} open={() => void select(h)} />}
                  </div>
                );
              })}
              {rows.length > visible && (
                <button
                  className={styles.more + " outlineButton"}
                  onClick={() => more(visible + 12)}
                >
                  Show {Math.min(12, rows.length - visible)} more <Icon name="down" />
                </button>
              )}
            </>
          )}
          <p className="endnote">
            Prices in millions of kronor. The brief applies your size, rooms, floor, location and
            fee criteria. Homes without an ask appear separately. Watch also includes homes above
            your maximum ask when the independent estimate fits. Price cuts compare the current ask
            with the first verified ask in the log. Check availability before acting.
          </p>
        </>
      )}
    </section>
  );
}
