"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { BarChart3, Calendar, Users, UserPlus, CreditCard, RefreshCw, Settings, LogOut, Loader2 ,ShoppingCart} from "lucide-react";
import { DashboardHeader } from "@/components/DashboardHeader";

interface UserData {
  id: string;
  email: string;
  name: string;
  roles: Array<{
    id: number;
    name: string;
    clientId: number;
    role_resources?: Array<{
      resource: string;
      permission_level: number;
      all: boolean;
    }>;
  }>;
  companyId: string;
  companyName: string;
}

const adminNavItems = [
  { to: "/dashboard", icon: BarChart3, label: "Dashboard" },
  { to: "/dashboard/events", icon: Calendar, label: "Events" },
  { to: "/dashboard/sponsors", icon: Users, label: "Sponsors" },
  { to: "/dashboard/subscribers", icon: UserPlus, label: "Subscribers" },
  // { to: "/dashboard/pricing-plans", icon: CreditCard, label: "Pricing Plans" },
  { to: "/dashboard/refresh-logs", icon: RefreshCw, label: "Refresh Logs" },
  { to: "/dashboard/settings", icon: Settings, label: "Settings" },
];

const subscriberNavItems = [
  { to: "/dashboard", icon: BarChart3, label: "Dashboard" },
  { to: "/dashboard/events", icon: Calendar, label: "My Events" },
  { to: "/dashboard/sponsors", icon: Users, label: "Sponsors" },
  { to: "/dashboard/subscribe", icon: ShoppingCart, label: "Subscribe" },
];

function getUserFromCookie(): UserData | null {
  if (typeof document === "undefined") return null;
  const cookies = document.cookie.split("; ");
  const userCookie = cookies.find((c) => c.startsWith("mazeEvents_user="));
  if (!userCookie) return null;
  try {
    return JSON.parse(decodeURIComponent(userCookie.split("=")[1])) as UserData;
  } catch {
    return null;
  }
}

function isAdminUser(user: UserData | null): boolean {
  console.log("isAdminUser user =================>", user);
  if (!user) {
    console.log("isAdminUser: no user, returning false");
    return false;
  }
  console.log("isAdminUser user.roles =================>", user.roles);
  const roleNames = (user.roles || []).map((r: any) => String((typeof r === "string" ? r : r?.name) ?? "").toLowerCase());
  console.log("isAdminUser roleNames =================>", roleNames);
  const isAdmin = roleNames.includes("admin") || roleNames.includes("client_administrator") || roleNames.includes("client administrator");
  console.log("isAdminUser isAdmin =================>", isAdmin);
  return isAdmin;
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [authChecked, setAuthChecked] = useState(false);
  const [user, setUser] = useState<UserData | null>(null);

  useEffect(() => {
    // Try cookie first (instant)
    const cookieUser = getUserFromCookie();
    if (cookieUser) setUser(cookieUser);

    // Verify token and fill user from API when cookie is missing
    fetch("/api/auth/me")
      .then(async (res) => {
        if (!res.ok) {
          router.replace("/auth?expired=true");
          return;
        }
        const data = await res.json() as { user: UserData };
        if (data.user && !cookieUser) {
          setUser(data.user);
        }
        setAuthChecked(true);
      })
      .catch(() => {
        router.replace("/auth?expired=true");
      });
  }, [router]);

  const isAdmin = isAdminUser(user);
  console.log(isAdmin,"============================isAdmin")
  const currentNavItems = isAdmin ? adminNavItems : subscriberNavItems;

  const handleSignOut = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore
    }
    router.push("/auth");
  };

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Sidebar */}
      <aside className="w-56 xl:w-64 shrink-0 bg-sidebar text-sidebar-foreground flex flex-col border-r border-sidebar-border">
        <div className="flex items-center gap-2 p-5 border-b border-sidebar-border">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground font-bold text-sm">
            M
          </div>
          <span className="font-bold text-lg">Maze Events</span>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {currentNavItems.map((item) => {
            const isActive =
              pathname === item.to ||
              (item.to !== "/dashboard" && pathname.startsWith(item.to));
            return (
              <Link
                key={item.to}
                href={item.to}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                  isActive
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                )}
              >
                <item.icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* <div className="p-3 border-t border-sidebar-border">
          <button
            type="button"
            onClick={handleSignOut}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground transition-colors"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div> */}
      </aside>

      {/* Main content */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <DashboardHeader user={user} onSignOut={handleSignOut} />
        <main className="flex-1 overflow-auto">{children}</main>
      </div>
    </div>
  );
}
