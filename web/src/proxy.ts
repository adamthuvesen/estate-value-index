import { NextResponse, type NextRequest } from "next/server";
import { acceptsLocalRequest, usesLocalRelease } from "@/lib/local-mode";

export function proxy(request: NextRequest) {
  if (!usesLocalRelease() && !process.env.FOLIO_LISTINGS_FILE) return NextResponse.next();
  if (!acceptsLocalRequest(request)) return new Response(null, { status: 403 });
  const path = request.nextUrl.pathname;
  if (usesLocalRelease() && /^\/(reference|api\/value-finder)(\/|$)/.test(path))
    return new Response(null, { status: 404 });
  const response = NextResponse.next();
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; connect-src 'self'; img-src 'self' data:; form-action 'self'; object-src 'none'; base-uri 'none'",
  );
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
