import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { sampleEvents, sampleSponsors, sampleScrapeLogs } from "@/lib/sample-data";
import { Calendar, Users, AlertTriangle, Clock } from "lucide-react";
import { cn } from "@/lib/utils";

export default function DashboardPage() {
  const activeEvents = sampleEvents.filter((e) => e.status === "Active").length;
  const upcomingEvents = sampleEvents.filter((e) => e.status === "Upcoming").length;
  const totalSponsors = sampleSponsors.length;
  const changedSponsors = sampleSponsors.filter((s) => s.changed).length;
  const lastScrape = sampleScrapeLogs.length > 0 ? new Date(sampleScrapeLogs[0].scrapedAt).toLocaleString() : "N/A";

  const stats = [
    { label: "Total Events", value: sampleEvents.length, sub: `${activeEvents} active - ${upcomingEvents} upcoming`, icon: Calendar, color: "text-primary" },
    { label: "Sponsors Tracked", value: totalSponsors, sub: "Across all events", icon: Users, color: "text-primary" },
    { label: "Changes Detected", value: changedSponsors, sub: "Since last refresh", icon: AlertTriangle, color: "text-destructive" },
    { label: "Last Refreshed", value: lastScrape, sub: "Every 6 hours", icon: Clock, color: "text-primary" },
  ];

  const recentLogs = sampleScrapeLogs.slice(0, 5);

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Dashboard</h1>
        <p className="text-muted-foreground">Overview of your event sponsor tracking.</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => (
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
        <CardHeader>
          <CardTitle>Recent Activity</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {recentLogs.map((log) => {
              const event = sampleEvents.find((e) => e.id === log.eventId);
              return (
                <div key={log.id} className="flex items-start gap-3 pb-3 border-b last:border-0 last:pb-0">
                  <div className={cn("mt-1 h-2 w-2 rounded-full flex-shrink-0", log.changesDetected ? "bg-destructive" : "bg-muted-foreground/30")} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-sm font-medium text-foreground">{event?.name}</span>
                      {log.changesDetected && <Badge variant="destructive" className="text-xs">Changed</Badge>}
                    </div>
                    <p className="text-sm text-muted-foreground">{log.summary}</p>
                    <p className="text-xs text-muted-foreground mt-1">{new Date(log.scrapedAt).toLocaleString()}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
