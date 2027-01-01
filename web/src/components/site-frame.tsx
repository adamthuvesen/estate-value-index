"use client";
import { Session } from "./folio/session";
import type { Edition } from "@/lib/market-source";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export function SiteFrame({
  edition,
  header,
  footer,
  children,
}: {
  edition: Edition;
  header: ReactNode;
  footer: ReactNode;
  children: ReactNode;
}) {
  const reference = usePathname().startsWith("/reference/");
  return (
    <Session edition={edition} reference={reference}>
      {!reference ? (
        children
      ) : (
        <div className="relative flex min-h-screen flex-col">
          {header}
          <main className="flex-1">{children}</main>
          {footer}
        </div>
      )}
    </Session>
  );
}
