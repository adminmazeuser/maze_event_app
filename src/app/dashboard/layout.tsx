"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { BarChart3, Calendar, Users, LogOut, Loader2,ShoppingCart } from "lucide-react";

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
  {to:"/dashboard/subscribe",icon:ShoppingCart,label:"Subscribe"},
  {to:"/dashboard/subscribers",icon:ShoppingCart,label:"Subscribers"},
  {to:"/dashboard/pricing-plans",icon:ShoppingCart,label:"Pricing Plans"},
  {to:"/dashboard/refresh-logs",icon:ShoppingCart,label:"Refresh Logs"},
  {to:"/dashboard/settings",icon:ShoppingCart,label:"Settings"}
];

const subscriberNavItems = [
  { to: "/dashboard", icon: BarChart3, label: "Dashboard" },
  { to: "/dashboard/events", icon: Calendar, label: "My Events" },
  { to: "/dashboard/sponsors", icon: Users, label: "Sponsors" },
  {to:"/dashboard/subscribe",icon:ShoppingCart,label:"Subscribe"},
];

// Helper to get user data from cookie
function getUserFromCookie(): UserData | null {
  if (typeof document === 'undefined') return null;
  
  const cookies = document.cookie.split('; ');
  const userCookie = cookies.find(c => c.startsWith('mazeEvents_user='));
  
  if (!userCookie) return null;
  
  try {
    const decoded = decodeURIComponent(userCookie.split('=')[1]);
    return JSON.parse(decoded) as UserData;
  } catch {
    return null;
  }
}

// Helper to check if user is admin
function isAdminUser(user: UserData | null): boolean {
  if (!user) return false;
  const roleNames = user.roles?.map(r => r.name.toLowerCase()) || [];
  return roleNames.includes('admin') || roleNames.includes('client administrator');
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [authChecked, setAuthChecked] = useState(false);
  const [user, setUser] = useState<UserData | null>(null);

  useEffect(() => {
    // Get user from cookie on mount
    const userData = getUserFromCookie();
    setUser(userData);
    
    // Verify token is still valid on mount
    fetch("/api/auth/me")
      .then((res) => {
        if (!res.ok) {
          // Token invalid or expired — redirect to login
          router.replace("/auth?expired=true");
        } else {
          setAuthChecked(true);
        }
      })
      .catch(() => {
        router.replace("/auth?expired=true");
      });
  }, [router]);

  // Determine which nav items to show based on user role
  const isAdmin = isAdminUser(user);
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
    <div className="flex min-h-screen">
      <aside className="w-64 bg-sidebar text-sidebar-foreground flex flex-col border-r border-sidebar-border">
        <div className="flex items-center gap-2 p-5 border-b border-sidebar-border">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground font-bold text-sm">M</div>
          <span className="font-bold text-lg">Maze Events</span>
        </div>
        <nav className="flex-1 p-3 space-y-1">
          {currentNavItems.map((item) => {
            const isActive = pathname === item.to || (item.to !== "/dashboard" && pathname.startsWith(item.to));
            return (
              <Link
                key={item.to}
                href={item.to}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-lg transition-colors",
                  isActive
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground",
                )}
              >
                <item.icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="p-3 border-t border-sidebar-border">
          <button
            type="button"
            onClick={handleSignOut}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground transition-colors"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>
      </aside>

      <main className="flex-1 overflow-auto">{children}</main>
    </div>
  );
}
