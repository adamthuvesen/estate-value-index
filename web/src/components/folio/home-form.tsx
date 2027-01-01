import { useState, useRef, useEffect } from "react";
import { applyListing } from "@/lib/listing-prefill";
import type { PredictionInput, ListingPrefillResponse } from "@/lib/prediction-types";
import { SAMPLE_LISTINGS } from "@/lib/sample-data";
import { examples } from "./examples";
import type { Listing } from "@/lib/listings";
import { kr, fetchListings, reportFor, valueHome, type Report } from "./model";
import { Icon } from "./ui";

const empty: PredictionInput = {
  ...applyListing(SAMPLE_LISTINGS[0].data, {}),
  municipality: "Stockholm",
  property_type: "Lägenhet",
};
const fields = [
  ["living_area", "Living area (m²)", 0.01, undefined, "any"],
  ["rooms", "Rooms", 0.01, undefined, "any"],
  ["listing_price", "Asking price (kr)", 1],
  ["monthly_fee", "Monthly fee (kr)", 0],
  ["floor", "Floor", -20, 200, "any"],
  ["construction_year", "Year built", 1800, 2100],
  ["days_on_market", "Days listed", 0],
  ["latitude", "Latitude", -90, 90, "any"],
  ["longitude", "Longitude", -180, 180, "any"],
] as const;
export function HomeForm({
  current,
  areas,
  open,
  synthetic,
  editing,
  local = false,
  browse,
  initial,
}: {
  current: Report;
  areas: string[];
  open: (report: Report) => void;
  synthetic: boolean;
  editing: boolean;
  local?: boolean;
  browse?: () => void;
  initial?: PredictionInput;
}) {
  const [form, setForm] = useState<PredictionInput | null>(
    initial ?? (editing ? current.input : null),
  );
  const [address, setAddress] = useState(editing && !initial ? current.name : "");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const change = (field: keyof PredictionInput, value: string) =>
    setForm((old) => old && { ...old, [field]: value });
  async function lookup() {
    const controller = new AbortController();
    request.current = controller;
    setBusy("Looking up listing…");
    setError("");
    try {
      if (local) {
        const { home } = await fetchListings<{ home: Listing | null }>({ url }, controller.signal);
        if (home) {
          setBusy("Valuing home…");
          const report = await reportFor(home, controller.signal);
          if (!controller.signal.aborted) open(report);
          return;
        }
      }
      const res = await fetch("/api/fetch-listing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
        signal: controller.signal,
      });
      const listing: ListingPrefillResponse = await res.json();
      if (!res.ok) {
        setError(listing.error || "Listing unavailable.");
        return;
      }
      setForm(applyListing(empty, listing));
      setAddress(listing.address ?? "");
    } catch {
      setError("Could not load this listing. Enter the details manually.");
    } finally {
      setBusy("");
    }
  }
  async function submit(input: PredictionInput) {
    if (!!input.latitude !== !!input.longitude) {
      setError("Provide both coordinates or leave both blank.");
      return;
    }
    if (!input.area.trim() || !input.municipality.trim()) {
      setError("Enter an area and municipality.");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy("Valuing home…");
    setError("");
    try {
      const report =
        current.listing &&
        address.trim() === current.name &&
        JSON.stringify(input) === JSON.stringify(current.input)
          ? await reportFor(current.listing, controller.signal)
          : await valueHome(
              address.trim() || input.area + " · " + input.living_area + " m²",
              input,
              controller.signal,
            );
      if (!controller.signal.aborted) open(report);
    } finally {
      setBusy("");
    }
  }
  return (
    <div className="homeForm">
      {synthetic && (
        <p className="notice">Local test environment · Models and sales use synthetic data.</p>
      )}
      <fieldset disabled={!!busy}>
        {!form ? (
          <>
            {browse && (
              <button className="browseHomes" onClick={browse}>
                <Icon name="home" /> Browse listings <Icon name="right" />
              </button>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void lookup();
              }}
            >
              <label htmlFor="listingUrl">Booli listing URL</label>
              <div className="urlRow">
                <input
                  id="listingUrl"
                  type="url"
                  required
                  placeholder="https://www.booli.se/annons/…"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
                <button className="primary">Import</button>
              </div>
              <small>
                {local
                  ? "Checks local listings, then sales with a verified listing URL."
                  : "Checks recorded sales with a verified listing URL. No live listings."}
              </small>
            </form>
            {error && <p role="alert">{error}</p>}
            <div className="formActions">
              <button
                className="outlineButton"
                onClick={() => {
                  setForm(empty);
                  setError("");
                }}
              >
                <Icon name="plus" /> Enter manually
              </button>
              <button
                className="link"
                onClick={() => {
                  setForm(current.input);
                  setAddress(current.name);
                  setError("");
                }}
              >
                Edit current home
              </button>
            </div>
            {!local && <div className="eyebrow">Illustrative reports</div>}
            {!local &&
              examples.map((item) => (
                <button key={item.key} className="choice" onClick={() => open(item)}>
                  <b>{item.name}</b>
                  <small>
                    {item.input.area} · {item.input.living_area} m² ·{" "}
                    {kr(+item.input.listing_price)}
                  </small>
                </button>
              ))}
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit(form);
            }}
          >
            <label>
              Address or nickname
              <input
                value={address}
                maxLength={100}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Optional · for this report only"
              />
            </label>
            <div className="fieldGrid">
              <label>
                Area
                <input
                  list="areaList"
                  value={form.area}
                  onChange={(e) => change("area", e.target.value)}
                  maxLength={160}
                  required
                />
              </label>
              <datalist id="areaList">
                {areas.map((area) => (
                  <option key={area} value={area} />
                ))}
              </datalist>
              <label>
                Municipality
                <input
                  value={form.municipality}
                  onChange={(e) => change("municipality", e.target.value)}
                  maxLength={120}
                  required
                />
              </label>
              {fields.map(([name, label, min, max, step]) => (
                <label key={name}>
                  {label}
                  <input
                    type="number"
                    step={step ?? 1}
                    min={min}
                    max={max}
                    required={name === "living_area"}
                    value={form[name]}
                    onChange={(e) => change(name, e.target.value)}
                  />
                </label>
              ))}
              <label>
                Type
                <select
                  value={form.property_type}
                  onChange={(e) => change("property_type", e.target.value)}
                >
                  {Array.from(
                    new Set([form.property_type, "Lägenhet", "Villa", "Radhus", "Kedjehus"]),
                  ).map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              {(["elevator", "balcony"] as const).map((field) => (
                <label key={field}>
                  {field === "elevator" ? "Elevator" : "Balcony"}
                  <select value={form[field]} onChange={(e) => change(field, e.target.value)}>
                    <option value="">Unknown</option>
                    <option value="true">Yes</option>
                    <option value="false">No</option>
                  </select>
                </label>
              ))}
            </div>
            <div className="inputSummary" role="status">
              {Number(form.listing_price) > 0 ? (
                <>
                  <b>{kr(+form.listing_price)}</b>{" "}
                  {Number(form.living_area) > 0 &&
                    " · " + kr(+form.listing_price / +form.living_area) + "/m²"}
                  <small>Independent and asking-price models</small>
                </>
              ) : (
                <>
                  <b>Independent valuation</b>
                  <small>No asking price supplied</small>
                </>
              )}
            </div>
            <p>
              <small>
                Area, municipality and living area are required. Add coordinates to compare by
                distance.
              </small>
            </p>
            {error && <p role="alert">{error}</p>}
            <div className="formActions">
              <button
                type="button"
                className="link"
                onClick={() => {
                  setForm(null);
                  setAddress("");
                  setError("");
                }}
              >
                Back
              </button>
              <button className="primary">
                Value home <Icon name="arrow" />
              </button>
            </div>
          </form>
        )}
      </fieldset>
      {busy && <p role="status">{busy}</p>}
    </div>
  );
}
