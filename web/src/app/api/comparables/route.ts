import { NextResponse } from "next/server";
import { findComparables, parseSubject } from "@/lib/comparables";
import { marketSource } from "@/lib/market-source";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const subject = parseSubject(await request.json().catch(() => null));
  if (!subject)
    return NextResponse.json({ error: "Check the area, size and coordinates." }, { status: 400 });
  try {
    const properties = await marketSource();
    return NextResponse.json(
      findComparables(subject, properties, new Date().toISOString().slice(0, 10)),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return NextResponse.json({ error: "Sales are currently unavailable." }, { status: 503 });
  }
}
