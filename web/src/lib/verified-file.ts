import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

export async function verifiedFile(path: string, hash: string) {
  const buf = await readFile(path);
  if (createHash("sha256").update(buf).digest("hex") !== hash)
    throw Error("Snapshot integrity check failed");
  return buf.toString("utf8");
}
