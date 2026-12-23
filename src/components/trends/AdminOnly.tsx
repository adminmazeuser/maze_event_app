"use client";

import { useState } from "react";
import { getUserFromCookie } from "@/lib/getUserFromCookie";
import { isAdminRole } from "@/lib/roleUtils";

/** Sponsor trends are for admins; others see a short note. */
export function AdminOnly({ children }: { children: React.ReactNode }) {
  const [isAdmin] = useState(() => isAdminRole(getUserFromCookie()?.roles));
  if (!isAdmin) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        Sponsor trends are available to admins only.
      </div>
    );
  }
  return <>{children}</>;
}
