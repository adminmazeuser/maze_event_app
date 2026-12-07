"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Calendar,
  Users,
  AlertTriangle,
  Clock,
  Loader2,
  Star,
} from "lucide-react";
import { cn, fetchWithAuth } from "@/lib/utils";
import { useRouter } from "next/navigation";
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Legend,
  Tooltip,
} from "recharts";
import { getUserFromCookie } from "@/lib/getUserFromCookie";
interface DashboardStats {
  totalEvents: number;
  activeEvents: number;
  upcomingEvents: number;
  completedEvents: number;
  totalSponsors: number;
  changedSponsors: number;
  tierDistribution: Record<string, number>;
  recentLogs: any[];
  events: any[];
}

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

// Helper to get user data from cookie

// Helper to check if user is admin
function isAdminUser(user: UserData | null): boolean {
  if (!user) return false;
  const roleNames = (user.roles || []).map((r: any) => String((typeof r === "string" ? r : r?.name) ?? "").toLowerCase());
  return (
    roleNames.includes("admin") || roleNames.includes("client_administrator") || roleNames.includes("client administrator")
  );
}

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [allLogs, setAllLogs] = useState<any[] | null>(null);
  const [user] = useState<UserData | null>(() => getUserFromCookie());
  const [subscribers, setSubscribers] = useState<any[]>([]);
  const router = useRouter();
  const [tierKeys, setTierKeys] = useState<string[]>([]);
  useEffect(() => {

    console.log(user,"=================user from cookie=================")
    const fetchSubscribers = async () => {
    try {
      const res = await fetch("/api/auth/users");
      if (!res.ok) throw new Error("Failed to fetch subscribers");
      const data = await res.json();
      const usersList = Array.isArray(data)
        ? data
        : data?.users || data?.data || [];
      setSubscribers(usersList);
    } catch (error) {
      console.error("Failed to load subscribers:", error);
      setSubscribers([]);
    }
  };

  const fetchStats = async () => {
    try {
      const res = await fetchWithAuth("/api/dashboard/stats");
      if (!res.ok) throw new Error("Failed to fetch stats");
      const data = await res.json();
      console.log("Dashboard Stats:", data);
      console.log("Tier Distribution:", data.tierDistribution);
      setStats(data);
      setTierKeys(Object.keys(data.tierDistribution || {}));
    } catch (error) {
      console.error("Error fetching dashboard stats:", error);
    } finally {
      setLoading(false);
    }
  };
    fetchStats();
    fetchSubscribers();

  }, []);


  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="p-6">
        <p className="text-muted-foreground">Failed to load dashboard data.</p>
      </div>
    );
  }

  const lastScrape =
    stats.recentLogs.length > 0
      ? new Date(stats.recentLogs[0].scraped_at).toLocaleString()
      : "N/A";

  const activeSubscribers = subscribers.filter(
    (sub) => sub.status === "Active",
  ).length;
  const totalSubscribers = subscribers.length;

  const statCards = [
    {
      label: "Total Events",
      value: stats.totalEvents,
      sub: `${stats.activeEvents} active - ${stats.upcomingEvents} upcoming`,
      icon: Calendar,
      color: "text-primary",
      onClick: () => router.push("/dashboard/events"),
    },
    {
      label: "Unique Sponsors",
      value: stats.totalSponsors,
      sub: `${stats.changedSponsors} with recent changes`,
      icon: Users,
      color: "text-primary",
      onClick: () => router.push("/dashboard/sponsors"),
    },
    {
      label: "Subscribers",
      value: totalSubscribers,
      sub: `${activeSubscribers} active`,
      icon: Users,
      color: "text-primary",
      onClick: () => router.push("/dashboard/subscribers"),
    },
    {
      label: "Monthly Revenue",
      value: "$ 0",
      sub: "From 4 paid subscribers",
      icon: AlertTriangle,
      color: "text-primary",
      onClick: () => router.push("/dashboard/pricing-plans"),
    },
  ];

  const isAdmin = isAdminUser(user);
 function getDynamicColor(name: string) {
  const key = name.trim().toLowerCase();

  const namedColors: Record<string, string> = {
    gold: "#D4AF37",
    silver: "#837f7f",
    bronze: "#CD7F32",
    platinum: "#E5E4E2",
    diamond: "#0ca9cc",
    dimond: "#1faccc",
    titanium: "#878681",
    copper: "#B87333",
    ruby: "#E0115F",
    emerald: "#50C878",
    sapphire: "#0F52BA",
    pearl: "#EAE0C8",
    crystal: "#A7D8DE",
    obsidian: "#0B1215",
    onyx: "#353935",
    jade: "#00A86B",
    amber: "#FFBF00",
    bronze_sponsor: "#CD7F32",
    others: "#6366f1",
    other: "#6366f1",
  };

  if (namedColors[key]) return namedColors[key];

  // CSS named color fallback (e.g. "tomato", "navy")
  if (typeof document !== "undefined") {
    const probe = document.createElement("div");
    probe.style.color = "";
    probe.style.color = key;
    if (probe.style.color !== "") return key;
  }

  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash % 360);
  const saturation = 65 + (hash % 20);
  const lightness = 45 + (hash % 10);
  return `hsl(${hue}, ${saturation}%, ${lightness}%)`;
}
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="p-6 pb-6 space-y-6 flex-shrink-0">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-foreground">
              {isAdmin
                ? "Admin Dashboard"
                : `Welcome back, ${user?.name || "User"}`}
            </h1>

            <p className="text-muted-foreground">
              {isAdmin
                ? "System-wide overview of events, sponsors, and subscribers."
                : "Here's what's happening with your tracked events and sponsors."}
            </p>
          </div>

          {/* <Button
            className="text-base font-bold"
            onClick={() => {
              router.push("/dashboard/subscribe");
            }}
          >
            <Star />
            Upgrade Plan
          </Button> */}
        </div>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {statCards.map((s) => (
            <Card
              key={s.label}
              className="hover:shadow-md cursor-pointer transition-all hover:scale-105"
              onClick={s.onClick}
            >
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  {s.label}
                </CardTitle>
                <s.icon className={cn("h-4 w-4", s.color)} />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-foreground">
                  {s.value}
                </div>
                <p className="text-xs text-muted-foreground mt-1">{s.sub}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
      <div
        className="flex-1 overflow-y-auto px-6 pt-8 pb-6 space-y-6 [&::-webkit-scrollbar]:hidden"
        style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
      >
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="h-full flex flex-col">
            <CardHeader>
              <CardTitle className="text-base">
                Event Status Breakdown
              </CardTitle>
            </CardHeader>
            <CardContent className="flex-1 flex flex-col justify-between gap-6">
              {(() => {
                const statusTotal =
                  stats.activeEvents +
                  stats.upcomingEvents +
                  stats.completedEvents;
                const frac = (n: number) =>
                  statusTotal > 0 ? (n / statusTotal) * 100 : 0;
                const pct = (n: number) => Math.round(frac(n));
                const rows = [
                  {
                    label: "Active",
                    value: stats.activeEvents,
                    color: "bg-green-500",
                  },
                  {
                    label: "Upcoming",
                    value: stats.upcomingEvents,
                    color: "bg-blue-500",
                  },
                  {
                    label: "Completed",
                    value: stats.completedEvents,
                    color: "bg-gray-400",
                  },
                ];

                return (
                  <>
                    <div className="flex items-end justify-between">
                      <div>
                        <p className="text-xs text-muted-foreground">
                          Total Events
                        </p>
                        <p className="text-3xl font-bold text-foreground leading-tight">
                          {stats.totalEvents}
                        </p>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {statusTotal} tracked by status
                      </span>
                    </div>

                    <div className="space-y-4">
                      {rows.map((r) => (
                        <div key={r.label} className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <div
                                className={cn(
                                  "w-3 h-3 rounded-full",
                                  r.color,
                                )}
                              />
                              <span className="text-sm text-muted-foreground">
                                {r.label}
                              </span>
                            </div>
                            <span className="text-sm font-medium">
                              {r.value}
                              <span className="ml-1 text-xs text-muted-foreground">
                                ({pct(r.value)}%)
                              </span>
                            </span>
                          </div>
                          <div className="w-full h-1.5 bg-gray-200 rounded-full overflow-hidden dark:bg-gray-700">
                            <div
                              className={cn("h-full rounded-full", r.color)}
                              style={{ width: `${frac(r.value)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>Status mix</span>
                        <span>{pct(stats.activeEvents)}% active</span>
                      </div>
                      <div className="w-full h-2 bg-gray-200 rounded-full flex overflow-hidden dark:bg-gray-700">
                        {rows.map((r) =>
                          r.value > 0 ? (
                            <div
                              key={r.label}
                              className={cn("h-full", r.color)}
                              style={{ width: `${frac(r.value)}%` }}
                            />
                          ) : null,
                        )}
                      </div>
                    </div>
                  </>
                );
              })()}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Sponsor Tier Distribution
              </CardTitle>
            </CardHeader>
            <CardContent>
              {(() => {
                const allowedTiers = tierKeys;
                const tierColors: Record<string, string> = {
                  Gold: "#fbbf24",
                  Silver: "#9ca3af",
                  Bronze: "#b45309",
                  Others: "#6366f1",
                };
                const filteredTiers = allowedTiers
                  .filter((tier) => stats.tierDistribution[tier] !== undefined)
                  .map((tier) => ({
                    name: tier,
                    value: stats.tierDistribution[tier],
                  }));

                return filteredTiers.length > 0 ? (
                  <ResponsiveContainer width="100%" height={250}>
                    <PieChart>
                      <Pie
                        data={filteredTiers}
                        cx="50%"
                        cy="50%"
                        labelLine={false}
                        // label={({ name, value }) => `${name}: ${value}`}
                        outerRadius={80}
                        fill="#8884d8"
                        dataKey="value"
                      >
                        {filteredTiers.map((entry) => (
                          <Cell
                            key={`cell-${entry.name}`}
                            fill={getDynamicColor(entry.name)}
                          />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex items-center justify-center h-[300px]">
                    <p className="text-sm text-muted-foreground">
                      No sponsor tier data available
                    </p>
                  </div>
                );
              })()}
            </CardContent>
          </Card>
        </div>

        <div
          className="grid gap-4"
          style={{ gridTemplateColumns: "1fr 0.43fr" }}
        >
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Recent Activity</CardTitle>
              {/* {allLogs && (
              <Button
                variant="ghost"
                size="sm"
                className="text-xs"
                onClick={() => setAllLogs(null)}
              >
                Show less
              </Button>
            )} */}
            </CardHeader>
            <CardContent>
              {(() => {
                const logs = allLogs || stats.recentLogs;
                if (logs.length === 0) {
                  return (
                    <p className="text-sm text-muted-foreground py-4">
                      No scraping activity yet. Go to Events and scrape sponsors
                      to see activity here.
                    </p>
                  );
                }
                return (
                  <div className="space-y-4">
                    {logs.map((log: any, idx: number) => {
                     
                      return (
                        <div
                          key={`${log.id}-${log.scraped_at ?? idx}`}
                          className="flex items-start gap-3 pb-3 border-b last:border-0 last:pb-0"
                        >
                          <div
                            className={cn(
                              "mt-1 h-2 w-2 rounded-full flex-shrink-0",
                              log.changes_detected
                                ? "bg-destructive"
                                : "bg-muted-foreground/30",
                            )}
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                              <span className="text-sm font-medium text-foreground">
                                {log?.event_name || `Event #${log.event_id}`}
                              </span>
                              {log.changes_detected && (
                                <Badge
                                  variant="destructive"
                                  className="text-xs"
                                >
                                  Changed
                                </Badge>
                              )}
                            </div>
                            <p className="text-sm text-muted-foreground">
                              {log.summary}
                            </p>
                            <p className="text-xs text-muted-foreground mt-1">
                              {new Date(log.scraped_at).toLocaleString()}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                    {/* {!allLogs && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="w-full text-muted-foreground"
                      onClick={loadAllLogs}
                      disabled={loadingMore}
                    >
                      {loadingMore ? (
                        <>
                          <Loader2 className="h-3 w-3 mr-2 animate-spin" />
                          Loading...
                        </>
                      ) : (
                        "Read more"
                      )}
                    </Button>
                  )} */}
                  </div>
                );
              })()}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <div className="h-2 w-2 rounded-full bg-blue-500" />
                System Status
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-3">
                <div>
                  <p className="text-xs text-muted-foreground">
                    Last Data Refresh
                  </p>
                  <p className="text-sm font-medium">{lastScrape}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">
                    Refresh Interval
                  </p>
                  <p className="text-sm font-medium">Every 6 hours</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">
                    Pending Changes
                  </p>
                  <p className="text-sm font-medium">
                    {stats.changedSponsors} sponsors flagged
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">
                    Total Sponsors
                  </p>
                  <p className="text-sm font-medium">
                    {stats.totalSponsors} sponsors tracked
                  </p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="w-full text-xs text-primary hover:text-primary"
                onClick={() => router.push("/dashboard/refresh-logs")}
              >
                View All Logs →
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
