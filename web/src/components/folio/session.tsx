"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { siteConfig } from "@/config/site";
import type { Edition } from "@/lib/market-source";
import { marketUrl, filtersFor, type Filters } from "@/lib/market";
import { initialPlan, type Plan } from "./finance";
import { initialQuery, type Listing, type ListingQuery } from "@/lib/listings";
import { examples } from "./examples";
import { HomeForm } from "./home-form";
import {
  firstBid,
  preferredBasis,
  limits,
  reportFor,
  fetchListings,
  type Report,
  type Basis,
} from "./model";
import { Icon, IconButton, Modal, jump } from "./ui";

const sections = [
  ["/", "Report"],
  ["/value-finder", "Sales"],
  ["/areas", "Areas"],
  ["/stats", "Market"],
  ["/shortlist", "Shortlist"],
] as const;
type WorkspaceState = {
  margin: number;
  setMargin: (v: number) => void;
  monthly: boolean;
  setMonthly: (show: boolean) => void;
  source: "draft" | "ask" | "estimate";
  setSource: (s: "draft" | "ask" | "estimate") => void;
  resetBid: () => void;
  plan: Plan;
  revise: (plan: Plan) => void;
  query: ListingQuery;
  setQuery: (q: ListingQuery) => void;
  report: Report;
  saved: Report[];
  bids: Record<string, number>;
  version: number;
  remember: (f: Filters) => void;
  basis: Basis;
  setBasis: (b: Basis) => void;
  dark: boolean;
  edition: Edition;
  bid: number;
  setBid: (amount: number) => void;
  open: (report: Report, chapter?: "bids") => void;
  save: (report: Report) => void;
  anchor?: { amount: number; label: string };
  test: (amount: number, label: string) => void;
  choose: () => void;
};
const Context = createContext<WorkspaceState | null>(null);
export function useWorkspace() {
  const state = useContext(Context);
  if (!state) throw Error("Missing EVI session");
  return state;
}

export function Session({
  edition,
  reference,
  children,
}: {
  edition: Edition;
  reference: boolean;
  children: ReactNode;
}) {
  const [initial, setInitial] = useState<Report | undefined>(
    edition.listings ? undefined : examples[0],
  );
  const [attempt, retry] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!edition.listings) return;
    const req = new AbortController();
    void fetchListings<{ home: Listing }>({ first: true }, req.signal)
      .then(({ home }) => reportFor(home, req.signal))
      .then((r) => {
        if (!req.signal.aborted) setInitial(r);
      })
      .catch(() => {
        if (!req.signal.aborted) setFailed(true);
      });
    return () => req.abort();
  }, [edition.listings, attempt]);
  if (!initial)
    return (
      <main className="folio">
        <div className="paper loading" role="status">
          <div className="eyebrow">{siteConfig.shortName}　 /　 Stockholm</div>
          {failed ? (
            <>
              <p>Couldn’t open the local listing snapshot.</p>
              <button
                className="primary"
                onClick={() => {
                  setFailed(false);
                  retry(attempt + 1);
                }}
              >
                Try again
              </button>
            </>
          ) : (
            <p>Preparing your report…</p>
          )}
        </div>
      </main>
    );
  return (
    <Workspace initial={initial} edition={edition} reference={reference}>
      {children}
    </Workspace>
  );
}

function Workspace({
  initial,
  edition,
  reference,
  children,
}: {
  initial: Report;
  edition: Edition;
  reference: boolean;
  children: ReactNode;
}) {
  const [margin, setMargin] = useState(3);
  const [monthly, setMonthly] = useState(false);
  const [source, setSource] = useState<WorkspaceState["source"]>("draft");
  const [plan, revise] = useState(initialPlan);
  const [query, setQuery] = useState(initialQuery);
  const [report, setReport] = useState(initial);
  const [saved, setSaved] = useState<Report[]>([]);
  const [bids, setBids] = useState<Record<string, number>>({});
  const [filters, remember] = useState(() => filtersFor({}));
  const [basis, setBasis] = useState<Basis>(() => preferredBasis(initial));
  const [version, setVersion] = useState(0);
  const [dark, setDark] = useState(false);
  const [chooser, setChooser] = useState(false);
  const [target, setTarget] = useState("");
  const path = usePathname(),
    router = useRouter();
  const open = (next: Report, chapter?: "bids") => {
    setTarget(chapter ?? "");
    setChooser(false);
    setReport(next);
    setBasis(preferredBasis(next));
    setVersion((v) => v + 1);
    setSaved((items) => items.map((r) => (r.key === next.key ? next : r)));
    if (path !== "/") router.push(chapter ? "/#" + chapter : "/");
    else window.scrollTo({ top: 0, behavior: "instant" });
  };
  const save = (r: Report) =>
    setSaved((items) =>
      items.some((h) => h.key === r.key) ? items.filter((h) => h.key !== r.key) : [...items, r],
    );
  const [anchors, setAnchors] = useState<Record<string, { amount: number; label: string }>>({});
  const anchor = anchors[report.key];
  const { lo, hi } = limits(report, anchor?.amount);
  const clamp = (value: number) => Math.max(lo, Math.min(hi, value));
  const bid = clamp(bids[report.key] ?? firstBid(report));
  const setBid = (value: number) => setBids((old) => ({ ...old, [report.key]: clamp(value) }));
  const test = (amount: number, label: string) => {
    setAnchors((old) => ({ ...old, [report.key]: { amount, label } }));
    setBids((old) => ({ ...old, [report.key]: amount }));
    setTarget("bids");
    router.push("/#bids");
  };
  useEffect(() => {
    if (path === "/" && target) {
      const id = requestAnimationFrame(() => {
        jump(target);
        setTarget("");
      });
      return () => cancelAnimationFrame(id);
    }
  }, [path, target]);
  const marked = saved.some((item) => item.key === report.key);
  const active = path.startsWith("/area/") || path.startsWith("/areas/") ? "/areas" : path;
  const choose = () => setChooser(true);
  if (reference) return children;
  return (
    <Context.Provider
      value={{
        margin,
        setMargin,
        monthly,
        setMonthly,
        source,
        setSource,
        resetBid: () => {
          setBids((old) => {
            const next = { ...old };
            delete next[report.key];
            return next;
          });
          setAnchors((old) => {
            const next = { ...old };
            delete next[report.key];
            return next;
          });
        },
        plan,
        revise,
        query,
        setQuery,
        remember,
        anchor,
        basis,
        setBasis,
        report,
        saved,
        bids,
        version,
        dark,
        edition,
        bid,
        setBid,
        open,
        save,
        test,
        choose,
      }}
    >
      <main className="folio" data-theme={dark ? "dark" : "light"}>
        <div className="paper" tabIndex={-1} id="top">
          <header className="mast">
            <Link href="/" aria-label={siteConfig.shortName + " home"}>
              <strong className="logo">
                <svg
                  width="32"
                  height="32"
                  viewBox="0 0 32 32"
                  fill="none"
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path
                    d="M2 28V16a14 14 0 1 1 28 0v12H2ZM6 28V16a10 10 0 1 1 20 0v12M10 28V16a6 6 0 1 1 12 0v12M14 28V16a2 2 0 1 1 4 0v12"
                    strokeWidth="2"
                  />
                </svg>
                {siteConfig.shortName}
              </strong>
            </Link>
            <nav aria-label={siteConfig.name}>
              {(edition.listings
                ? [
                    ...(edition.tracker ? [["/brief", "Brief"]] : []),
                    ["/listings", "Listings"],
                    ...sections,
                  ]
                : sections
              ).map(([href, label]) => (
                <Link
                  key={href}
                  href={
                    href === "/" ||
                    href === "/brief" ||
                    href === "/shortlist" ||
                    href === "/listings"
                      ? href
                      : marketUrl(href, filters)
                  }
                  prefetch={false}
                  aria-current={active === href ? "page" : undefined}
                >
                  {label}
                  {href === "/shortlist" && <span>{saved.length}</span>}
                </Link>
              ))}
            </nav>
            <div className="actions">
              <button className="outlineButton" onClick={choose}>
                Change home <Icon name="down" size={15} />
              </button>
              {path === "/" && (
                <IconButton
                  icon="book"
                  label={marked ? "Remove from shortlist" : "Save to shortlist"}
                  filled={marked}
                  onClick={() => save(report)}
                />
              )}
              <IconButton
                icon={dark ? "sun" : "moon"}
                label="Toggle light and dark"
                className="appearance"
                onClick={() => setDark(!dark)}
              />
            </div>
          </header>
          {children}
          <footer>
            <button onClick={() => jump("top")}>
              Back to top <span aria-hidden="true">↑</span>
            </button>
            <div className="links">
              {!edition.listings &&
                !edition.version &&
                path !== "/shortlist" &&
                !path.startsWith("/areas/") &&
                path !== "/listings" && (
                  <Link href={"/reference" + (path === "/" ? "/predictor" : path)} prefetch={false}>
                    Detailed {path === "/" || path === "/predictor" ? "predictor" : "report"}{" "}
                    <span aria-hidden="true">↗</span>
                  </Link>
                )}
              <small>
                {siteConfig.name} · Stockholm
                {edition.version
                  ? " · " + edition.version
                  : edition.synthetic
                    ? " · Synthetic test data"
                    : ""}
              </small>
            </div>
          </footer>
          {chooser && (
            <Modal title="Change home" close={() => setChooser(false)}>
              <HomeForm
                current={report}
                areas={edition.areas}
                synthetic={edition.synthetic}
                editing={false}
                local={edition.listings}
                browse={
                  edition.listings && path !== "/listings"
                    ? () => {
                        setChooser(false);
                        router.push("/listings");
                      }
                    : undefined
                }
                open={open}
              />
            </Modal>
          )}
        </div>
      </main>
    </Context.Provider>
  );
}
