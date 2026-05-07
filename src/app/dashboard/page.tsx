"use client";

import { getUserFromCookie } from "@/lib/getUserFromCookie";
import { isAdminRole } from "@/lib/roleUtils";
import AdminDashboard from "@/components/dashboard/AdminDashboard";
import SubscriberDashboard from "@/components/dashboard/SubscriberDashboard";

export default function DashboardPage() {
  const user = getUserFromCookie();
  const isAdmin = isAdminRole(user?.roles);

  if (isAdmin) return <AdminDashboard />;
  return <SubscriberDashboard />;
}
