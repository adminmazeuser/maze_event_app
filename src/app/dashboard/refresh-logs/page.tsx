"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { RefreshCw, AlertTriangle, CheckCircle, Clock } from "lucide-react";

interface Event {
  id: string;
  name: string;
  lastRefresh: string | null;
}

interface RefreshLog {
  id: string;
  event: string;
  refreshedAt: string;
  status: "changes" | "no_changes";
  summary: string;
}

const demoEvents: Event[] = [
  { id: "1", name: "TechConnect Summit 2026", lastRefresh: "12/02/2026" },
  { id: "2", name: "Global Marketing Expo", lastRefresh: "12/02/2026" },
  { id: "3", name: "AI & Data Science Forum", lastRefresh: "10/02/2026" },
  { id: "4", name: "FinTech World 2025", lastRefresh: null },
];

const demoRefreshLogs: RefreshLog[] = [
  {
    id: "1",
    event: "TechConnect Summit 2026",
    refreshedAt: "12/02/2026, 20:00:00",
    status: "changes",
    summary:
      "Cloudverse inc. tier updated from Silver to Gold. NeuralWorks website URL changed.",
  },
  {
    id: "2",
    event: "Global Marketing Expo",
    refreshedAt: "12/02/2026, 20:00:00",
    status: "changes",
    summary: "EngagePro logo URL updated.",
  },
  {
    id: "3",
    event: "TechConnect Summit 2026",
    refreshedAt: "12/02/2026, 14:00:00",
    status: "no_changes",
    summary: "No changes detected.",
  },
  {
    id: "4",
    event: "Global Marketing Expo",
    refreshedAt: "12/02/2026, 14:00:00",
    status: "no_changes",
    summary: "No changes detected.",
  },
  {
    id: "5",
    event: "AI & Data Science Forum",
    refreshedAt: "10/02/2026, 20:00:00",
    status: "no_changes",
    summary: "No changes detected.",
  },
];

export default function RefreshLogsPage() {
  const [refreshLogs, setRefreshLogs] = useState<RefreshLog[]>(demoRefreshLogs);
  const [selectedEvent, setSelectedEvent] = useState<string>("all");
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefreshAll = async () => {
    setIsRefreshing(true);
    // Simulate API call
    setTimeout(() => {
      setIsRefreshing(false);
      alert("All events refreshed successfully!");
    }, 2000);
  };

  const handleRefreshEvent = (eventId: string) => {
    alert(`Refreshing event ${eventId}...`);
  };

  const filteredLogs =
    selectedEvent === "all"
      ? refreshLogs
      : refreshLogs.filter((log) => log.event === selectedEvent);

  const totalRefreshes = refreshLogs.length;
  const changesDetected = refreshLogs.filter(
    (log) => log.status === "changes"
  ).length;
  const eventsTracked = new Set(refreshLogs.map((log) => log.event)).size;
  const lastRefresh =
    refreshLogs.length > 0
      ? refreshLogs[0].refreshedAt
      : "Never";

  return (
    <div className="flex flex-col gap-8 p-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Refresh Logs</h1>
          <p className="text-muted-foreground">
            Track sponsor data refreshes and trigger manual scrapes per event.
          </p>
        </div>
        <Button
          onClick={handleRefreshAll}
          disabled={isRefreshing}
          className="gap-2"
          size="lg"
        >
          <RefreshCw className={`h-5 w-5 ${isRefreshing ? "animate-spin" : ""}`} />
          Refresh All Events
        </Button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              Total Refreshes
            </CardTitle>
            <RefreshCw className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{totalRefreshes}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              Changes Detected
            </CardTitle>
            <AlertTriangle className="h-4 w-4 text-destructive" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-destructive">
              {changesDetected}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Events Tracked</CardTitle>
            <CheckCircle className="h-4 w-4 text-green-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">
              {eventsTracked}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Last Refresh</CardTitle>
            <Clock className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-sm font-bold">{lastRefresh}</div>
          </CardContent>
        </Card>
      </div>

      {/* Manual Refresh by Event Section */}
      <div className="space-y-4">
        <div className="space-y-2">
          <h2 className="text-xl font-semibold">Manual Refresh by Event</h2>
          <p className="text-sm text-muted-foreground">
            Trigger manual scrapes for individual events.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {demoEvents.map((event) => (
            <Card key={event.id} className="flex flex-col">
              <CardContent className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                <div>
                  <h3 className="font-medium text-sm">{event.name}</h3>
                  <p className="text-xs text-muted-foreground mt-1">
                    {event.lastRefresh
                      ? `Last: ${event.lastRefresh}`
                      : "Never refreshed"}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full"
                  onClick={() => handleRefreshEvent(event.id)}
                >
                  <RefreshCw className="h-4 w-4" />
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      {/* Refresh History Section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold">Refresh History</h2>
          <Select value={selectedEvent} onValueChange={setSelectedEvent}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Events</SelectItem>
              {demoEvents.map((event) => (
                <SelectItem key={event.id} value={event.name}>
                  {event.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="border rounded-lg overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Event</TableHead>
                <TableHead>Refreshed At</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Summary</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredLogs.map((log) => (
                <TableRow key={log.id}>
                  <TableCell className="font-medium">{log.event}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {log.refreshedAt}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        log.status === "changes"
                          ? "destructive"
                          : "secondary"
                      }
                    >
                      {log.status === "changes"
                        ? "Changes"
                        : "No Changes"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {log.summary}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}
