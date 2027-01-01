import { isOffline } from "./local-mode";
import { verifiedFile } from "./verified-file";
import { readSeries, type IndexScope } from "./mix-index";

// This optional research snapshot is local to the offline edition.
export async function loadMixIndex(scope: IndexScope, months: number, end: string) {
  const { EVI_MIX_INDEX_FILE: file, EVI_MIX_INDEX_SHA256: digest } = process.env;
  if (!file || !digest || !isOffline()) return;
  try {
    return readSeries(JSON.parse(await verifiedFile(file, digest)), scope, months, end);
  } catch {
    return;
  }
}
