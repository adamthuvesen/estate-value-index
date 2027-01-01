import { isOffline } from "./local-mode";
import { verifiedFile } from "./verified-file";

type Digests = Record<string, string>;
type Stamp = { package_version: string; commit_sha: string };
type Release = Stamp & {
  models: Digests;
  component_sha256: Digests;
  valuation_recipe: string;
  snapshot: { sales: number; through: string; sha256: string };
  version: string;
  notes: string;
};
type Health = {
  status: string;
  valuation_recipe: string;
  component_sha256: Digests;
  models: Record<string, Stamp & { sha256: string }>;
};

const digest = /^[a-f0-9]{64}$/;
function validDigests(pins: Digests) {
  return (
    !!pins &&
    Object.keys(pins).length > 0 &&
    Object.values(pins).every((pin) => typeof pin === "string" && digest.test(pin))
  );
}

export async function localRelease() {
  const { EVI_LOCAL_MANIFEST: path, EVI_LOCAL_MANIFEST_SHA256: hash, FOLIO_SNAPSHOT } = process.env;
  if (!isOffline() || !path || !hash || !FOLIO_SNAPSHOT)
    throw Error("Incomplete local configuration");
  const release: Release = JSON.parse(await verifiedFile(path, hash));
  const { snapshot, models, component_sha256 } = release;
  if (
    !validDigests(models) ||
    !models.no_list_price ||
    !models.with_list_price ||
    Object.keys(models).length !== 2 ||
    !validDigests(component_sha256) ||
    !release.package_version ||
    !/^[a-f0-9]{40}$/.test(release.commit_sha) ||
    !["neighbourhood-v1", "neighbourhood-v2"].includes(release.valuation_recipe) ||
    !Number.isSafeInteger(snapshot?.sales) ||
    snapshot.sales < 1 ||
    !digest.test(snapshot.sha256) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(snapshot.through) ||
    typeof release.notes !== "string" ||
    typeof release.version !== "string" ||
    !release.version
  )
    throw Error("Invalid local release");
  return release;
}

// Validate the running service for every request. A restarted sidecar may serve
// different artifacts even when the web process and the release file are unchanged.
export async function localHealth() {
  const pins = await localRelease();
  const response = await fetch(process.env.PREDICTION_API_URL + "/health", {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw Error("Local prediction service unavailable");
  const data: Health = await response.json();
  if (
    data.status !== "healthy" ||
    data.valuation_recipe !== pins.valuation_recipe ||
    Object.keys(data.models).length !== 2 ||
    !Object.entries(pins.models).every(([key, hash]) => {
      const model = data.models[key];
      return (
        model?.sha256 === hash &&
        model.package_version === pins.package_version &&
        model.commit_sha === pins.commit_sha
      );
    }) ||
    Object.keys(data.component_sha256).length !== Object.keys(pins.component_sha256).length ||
    !Object.entries(pins.component_sha256).every(
      ([key, hash]) => data.component_sha256[key] === hash,
    )
  )
    throw Error("Local model version mismatch");
  return { ...data, mode: "local neighbourhood", snapshot: pins.snapshot };
}
