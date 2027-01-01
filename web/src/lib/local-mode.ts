const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;

export function isOffline() {
  return (
    process.env.GCS_ENABLED === "false" &&
    process.env.FOLIO_SYNTHETIC !== "true" &&
    loopback.test(process.env.FOLIO_LOCAL_ORIGIN ?? "") &&
    loopback.test(process.env.PREDICTION_API_URL ?? "")
  );
}

// A partial configuration must never silently select the public dataset.
export function usesLocalRelease() {
  return [
    process.env.EVI_LOCAL_MANIFEST,
    process.env.EVI_LOCAL_MANIFEST_SHA256,
    process.env.FOLIO_SNAPSHOT,
  ].some((value) => value !== undefined);
}

export function acceptsLocalRequest(request: Request, requireOrigin = false) {
  if (!isOffline()) return false;
  const local = new URL(process.env.FOLIO_LOCAL_ORIGIN!);
  const host = request.headers.get("host");
  const origin = request.headers.get("origin");
  return (
    (host === local.host || host === "localhost:" + local.port) &&
    ((!requireOrigin && origin === null) || origin === "http://" + host) &&
    request.headers.get("sec-fetch-site") !== "cross-site" &&
    (request.method !== "POST" ||
      request.headers.get("content-type")?.split(";")[0].trim() === "application/json")
  );
}
