"use client";

import { useState } from "react";
import { getUserFromCookie } from "@/lib/getUserFromCookie";
import { isAdminRole } from "@/lib/roleUtils";
import { AdminEventsView } from "@/components/events/AdminEventsView";
import { SubscriberEventsView } from "@/components/events/SubscriberEventsView";

export default function EventsPage() {
  const [userRole] = useState<"admin" | "subscriber">(() => {
    const user = getUserFromCookie();
    return isAdminRole(user?.roles) ? "admin" : "subscriber";
  });

  if (userRole === "admin") return <AdminEventsView />;
  return <SubscriberEventsView />;
}
