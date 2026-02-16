"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar, Users, AlertTriangle, Clock, Loader2 } from "lucide-react";
import { cn, fetchWithAuth } from "@/lib/utils";

interface DashboardStats {
  totalEvents: number;
  activeEvents: number;
  upcomingEvents: number;
  totalSponsors: number;
  changedSponsors: number;
  recentLogs: any[];
  events: any[];
}

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [allLogs, setAllLogs] = useState<any[] | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    fetchStats();
  }, []);

  const fetchStats = async () => {
    try {
      const res = await fetchWithAuth("/api/dashboard/stats");
      if (!res.ok) throw new Error("Failed to fetch stats");
      const data = await res.json();
      setStats(data);
    } catch (error) {
      console.error("Error fetching dashboard stats:", error);
    } finally {
      setLoading(false);
    }
  };

  const loadAllLogs = async () => {
    setLoadingMore(true);
    try {
      const res = await fetchWithAuth("/api/scrape-logs?limit=100");
      if (!res.ok) throw new Error("Failed to fetch logs");
      const data = await res.json();
      setAllLogs(data.data || []);
    } catch (error) {
      console.error("Error fetching all logs:", error);
    } finally {
      setLoadingMore(false);
    }
  };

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

  const statCards = [
    { label: "Total Events", value: stats.totalEvents, sub: `${stats.activeEvents} active - ${stats.upcomingEvents} upcoming`, icon: Calendar, color: "text-primary" },
    { label: "Sponsors Tracked", value: stats.totalSponsors, sub: "Across all events", icon: Users, color: "text-primary" },
    { label: "Changes Detected", value: stats.changedSponsors, sub: "Since last refresh", icon: AlertTriangle, color: "text-destructive" },
    { label: "Last Refreshed", value: lastScrape, sub: "Every 6 hours", icon: Clock, color: "text-primary" },
  ];

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Dashboard</h1>
        <p className="text-muted-foreground">Overview of your event sponsor tracking.</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {statCards.map((s) => (
          <Card key={s.label}>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">{s.label}</CardTitle>
              <s.icon className={cn("h-4 w-4", s.color)} />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-foreground">{s.value}</div>
              <p className="text-xs text-muted-foreground mt-1">{s.sub}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Recent Activity</CardTitle>
          {allLogs && (
            <Button variant="ghost" size="sm" className="text-xs" onClick={() => setAllLogs(null)}>
              Show less
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {(() => {
            const logs = allLogs || stats.recentLogs;
            if (logs.length === 0) {
              return <p className="text-sm text-muted-foreground py-4">No scraping activity yet. Go to Events and scrape sponsors to see activity here.</p>;
            }
            return (
              <div className="space-y-4">
                {logs.map((log: any) => {
                  const event = stats.events.find((e: any) => String(e.id) === String(log.event_id));
                  return (
                    <div key={log.id} className="flex items-start gap-3 pb-3 border-b last:border-0 last:pb-0">
                      <div className={cn("mt-1 h-2 w-2 rounded-full flex-shrink-0", log.changes_detected ? "bg-destructive" : "bg-muted-foreground/30")} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-sm font-medium text-foreground">{event?.name || `Event #${log.event_id}`}</span>
                          {log.changes_detected && <Badge variant="destructive" className="text-xs">Changed</Badge>}
                        </div>
                        <p className="text-sm text-muted-foreground">{log.summary}</p>
                        <p className="text-xs text-muted-foreground mt-1">{new Date(log.scraped_at).toLocaleString()}</p>
                      </div>
                    </div>
                  );
                })}
                {!allLogs && (
                  <Button variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={loadAllLogs} disabled={loadingMore}>
                    {loadingMore ? <><Loader2 className="h-3 w-3 mr-2 animate-spin" />Loading...</> : "Read more"}
                  </Button>
                )}
              </div>
            );
          })()}
        </CardContent>
      </Card>
    </div>
  );
}
