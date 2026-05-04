"use client";

import { useState } from "react";
import { getUserFromCookie } from "@/lib/getUserFromCookie";
import { isAdminRole } from "@/lib/roleUtils";
import { AdminSponsorsView } from "@/components/sponsors/AdminSponsorsView";
import { SubscriberSponsorsView } from "@/components/sponsors/SubscriberSponsorsView";

export default function SponsorsPage() {
  const [userRole] = useState<"admin" | "subscriber">(() => {
    const user = getUserFromCookie();
    return isAdminRole(user?.roles) ? "admin" : "subscriber";
  });

  if (userRole === "admin") {
    return <AdminSponsorsView />;
  }

  // Subscriber view
  return <SubscriberSponsorsView />;
}
