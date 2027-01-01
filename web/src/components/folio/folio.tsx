"use client";
import { locate as locationFor } from "@/lib/geography";
import { ReportSwitcher } from "./switcher";
import { areaPath } from "@/lib/market";
import Link from "next/link";
import { useWorkspace } from "./session";
import { useEffect, useState } from "react";
import type { Sale } from "@/lib/comparables";

import { HomeForm } from "./home-form";
import { Valuation, Method } from "./valuation";
import { filterSales, initialFilters, SaleDetails, Sales } from "./sales";
import { Brf } from "./brf";
import { Offer } from "./offer";
import { Bid, BidForm } from "./bid";
import { askingPrice, kr, dateLabel } from "./model";
import { Icon, jump, Modal } from "./ui";

type Dialog = "edit" | "method" | "sale" | "amount" | "about" | "subject";
function useChapter() {
  const [current, setCurrent] = useState("top");
  useEffect(() => {
    const track = () => {
      const sales = document.getElementById("evidence"),
        bid = document.getElementById("bids");
      const mark = Math.min(innerHeight * 0.4, 340);
      const end = scrollY + innerHeight >= document.documentElement.scrollHeight - 4;
      setCurrent(
        bid && (bid.getBoundingClientRect().top < mark || end)
          ? "bids"
          : sales && sales.getBoundingClientRect().top < mark
            ? "evidence"
            : "top",
      );
    };
    track();
    window.addEventListener("scroll", track, { passive: true });
    window.addEventListener("resize", track);
    return () => {
      window.removeEventListener("scroll", track);
      window.removeEventListener("resize", track);
    };
  }, []);
  return current;
}

export function HomeReport() {
  const { version } = useWorkspace();
  return <Dossier key={version} />;
}
function Dossier() {
  const {
    report: r,
    edition: { areas, synthetic, notes, listings, version: stamp },
    dark,
    open,
    bid,
    setBid,
  } = useWorkspace();
  const { basis, setBasis, plan } = useWorkspace();
  const [filters, setFilters] = useState(initialFilters);
  const [active, setActive] = useState<number>();
  const [hover, onHover] = useState<number | null>(null);
  const [dialog, show] = useState<Dialog>();
  const chapter = useChapter();
  const sales = filterSales(r, filters),
    selected = sales.find((s) => s.id === active);
  const select = (s?: Sale) => setActive(s?.id);
  const details = (s: Sale) => {
    select(s);
    show("sale");
  };
  const explain = () => show("method");
  const close = () => show(undefined);
  const go = (id: string) => {
    close();
    requestAnimationFrame(() => jump(id));
  };
  const test = (amount: number) => {
    setBid(amount);
    go("bids");
  };
  const locate = () => go("evidence");
  const d = r.input,
    ask = askingPrice(d);
  const listing = r.listing;
  const place = locationFor(d);
  const facts = [
    d.living_area + " m²",
    d.rooms && d.rooms + (+d.rooms === 1 ? " room" : " rooms"),
    d.floor && "Floor " + d.floor,
    listing?.year ? "Built " + listing.year : d.construction_year && "Built " + d.construction_year,
  ]
    .filter(Boolean)
    .join("　·　");
  const canBid = !!(ask || Object.keys(r.estimates).length || r.comparisons?.sales.length);
  const origin =
    r.demo !== undefined
      ? "Illustrative data"
      : synthetic
        ? "Synthetic test data"
        : stamp
          ? "Custom inputs · " + stamp
          : "Report details";
  const modalTitle = {
    edit: "Review home",
    method: "Reading the estimate",

    sale: selected?.name ?? "Sale",
    amount: "Enter a test bid",
    about: "About this report",
    subject: r.name,
  };
  return (
    <>
      <div className="chapters" role="navigation" aria-label="Home report">
        <button aria-current={chapter === "top" ? "location" : undefined} onClick={() => go("top")}>
          Valuation
        </button>
        <button aria-current={chapter === "evidence" ? "location" : undefined} onClick={locate}>
          {r.comparisons?.kind === "distance" ? "Nearby sales" : "Area sales"}
        </button>
        {canBid && (
          <button
            aria-current={chapter === "bids" ? "location" : undefined}
            onClick={() => go("bids")}
          >
            Test a bid
          </button>
        )}
        {listing && <ReportSwitcher />}
        <Link href="/predictor" aria-label="Edit home">
          Edit home <Icon name="edit" size={14} />
        </Link>
      </div>
      <article>
        <div className="hero" data-listed={!!listing}>
          <div
            aria-hidden="true"
            className="print"
            style={{
              backgroundImage:
                "url(/folio/street-" +
                (r.demo ?? (listing ? Number(d.listing_id.slice(-2)) % 3 : 0)) +
                ".webp)",
            }}
          />
          {listing && <span className="artCredit">Illustration</span>}
          <div className="intro">
            <div className="locale">
              <div className="eyebrow">
                {listing &&
                (place.source !== "unmapped" || areas.some((area) => area === d.area)) ? (
                  <Link className="areaRoute" href={areaPath(place.key)} prefetch={false}>
                    {place.key} ↗
                  </Link>
                ) : (
                  d.area
                )}
                <span className="cityName">　/　{d.municipality}</span>
              </div>
              <button className="demo" onClick={() => show("about")}>
                {listing ? listing.stage + " · " + dateLabel(listing.date) : origin}{" "}
                <Icon name="info" size={13} />
              </button>
            </div>
            <h1 className={listing ? "activeName" : undefined}>{r.name}</h1>
            <div className="facts">{facts}</div>
            <div className="ask">
              <span>Asking price</span>
              <strong>
                {ask
                  ? kr(ask)
                  : listing
                    ? listing.stage === "Bidding"
                      ? "Unverified"
                      : "Not shown"
                    : "Not supplied"}
              </strong>
              <small>
                {ask !== null && kr(ask / +d.living_area) + "/m²"}
                {ask !== null && d.monthly_fee && <span className="sep"> · </span>}
                {d.monthly_fee && kr(+d.monthly_fee) + "/month"}
              </small>
            </div>
            {listing && (
              <div className="provenance">
                <a href={listing.url} target="_blank" rel="noopener noreferrer">
                  View on Booli <span aria-hidden="true">↗</span>
                </a>
                {listing.viewing && <span>Viewing · {listing.viewing}</span>}
                {listing.stage === "Bidding" && listing.displayedPrice && (
                  <span>{kr(listing.displayedPrice)} shown during bidding · excluded</span>
                )}
                {d.balcony && <span>Balcony</span>}
                {d.elevator && <span>Lift</span>}
              </div>
            )}
          </div>
        </div>
        <Valuation
          report={r}
          basis={basis}
          change={setBasis}
          explain={explain}
          edit={() => show("edit")}
        />
        {listings && <Offer />}
        <Sales
          report={r}
          {...{ sales, filters, selected, select, hover, onHover, test, details, dark }}
          subject={() => show("subject")}
          setFilters={(next) => {
            setFilters(next);
            if (selected && !filterSales(r, next).includes(selected)) select();
          }}
        />
        {canBid && (
          <Bid
            report={r}
            {...{ sales, selected, hover, onHover, basis, bid, setBid, explain, details, locate }}
            edit={() => show("amount")}
          />
        )}
        {listings && <Brf report={r} />}
      </article>
      {dialog && (
        <Modal key={dialog} title={modalTitle[dialog]} close={close}>
          {dialog === "edit" && (
            <HomeForm
              current={r}
              areas={areas}
              synthetic={synthetic}
              editing
              local={listings}
              open={open}
            />
          )}
          {dialog === "method" && <Method report={r} basis={basis} />}
          {dialog === "subject" && (
            <>
              <p>
                {d.area} · {facts}
              </p>
              <h3>{ask ? kr(ask) : "No asking price"}</h3>
              <button className="primary" onClick={() => go("top")}>
                Read valuation
              </button>
            </>
          )}
          {dialog === "about" && (
            <>
              {listing && (
                <p>
                  Booli snapshot · {dateLabel(listing.date)}. Confirm availability and viewings with
                  the agent.{" "}
                  {listing.buildingMatch
                    ? "The location is an approximate building match from earlier sales."
                    : "No reliable building match. Comparisons use the area."}
                </p>
              )}
              <p>
                {r.demo !== undefined
                  ? "This is an illustrative home. The address, map, sales and example estimates are fictional. Use Change home to import a listing or enter your own details."
                  : synthetic
                    ? "This local environment uses synthetic listings and test models. Its prices are for testing only."
                    : notes ||
                      "This report uses the supplied home details and available sales. Building artwork is illustrative."}
              </p>
              <p>
                Shortlists and test bids last until you reload or leave this page. The calculator
                compares a scenario with a {plan.ceiling / 1e6} M kr ceiling. It never submits bids.
              </p>
              <button className="primary" onClick={() => show("edit")}>
                Review inputs
              </button>
              <button className="link" onClick={explain}>
                About the estimate
              </button>
            </>
          )}
          {dialog === "amount" && (
            <BidForm
              report={r}
              bid={bid}
              apply={(value) => {
                setBid(value);
                close();
              }}
            />
          )}
          {dialog === "sale" && selected && (
            <SaleDetails s={selected} report={r} test={test} locate={locate} />
          )}
        </Modal>
      )}
    </>
  );
}
