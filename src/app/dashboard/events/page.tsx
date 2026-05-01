"use client";

import { useState, useEffect, useCallback } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Plus, Pencil, Trash2, ExternalLink, Eye, AlertCircle, Loader2, RefreshCw, History } from "lucide-react";
import { toast } from "sonner";
import { cn, fetchWithAuth } from "@/lib/utils";
import { getUserFromCookie } from "@/lib/getUserFromCookie";

interface Event {
  id: string | number;
  name: string;
  description: string;
  start_date?: string;
  end_date?: string;
  startDate?: string;
  endDate?: string;
  location: string;
  sponsors_portal_link?: string;
  sponsorsPortalLink?: string;
  status: "Active" | "Upcoming" | "Completed";
  created_at?: string;
  createdAt?: string;
}

interface Sponsor {
  id: number;
  event_id: number;
  name: string;
  logo_url: string | null;
  tier: string | null;
  website_url: string | null;
  changed: boolean;
  created_at: string;
  updated_at: string;
}

interface ScrapeLog {
  id: number;
  event_id: number;
  scraped_at: string;
  changes_detected: boolean;
  summary: string;
  sponsors_found: number;
}

const tierColors: Record<string, string> = {
  Gold: "bg-yellow-100 text-yellow-800 border-yellow-300",
  Silver: "bg-gray-100 text-gray-600 border-gray-300",
  Bronze: "bg-orange-100 text-orange-800 border-orange-300",
  Platinum: "bg-purple-100 text-purple-800 border-purple-300",
  Diamond: "bg-cyan-100 text-cyan-800 border-cyan-300",
};

const statusColors: Record<string, string> = {
  Active: "bg-green-100 text-green-800 border-green-200",
  Upcoming: "bg-blue-100 text-blue-800 border-blue-200",
  Completed: "bg-gray-100 text-gray-800 border-gray-200",
};

const emptyForm: { name: string; description: string; startDate: string; endDate: string; location: string; sponsorsPortalLink: string; status: string } = {
  name: "", description: "", startDate: "", endDate: "", location: "", sponsorsPortalLink: "", status: "Upcoming",
};

// Helper to check if user is admin
function isAdminUser(user: any): boolean {
  if (!user) return false;
  const roleNames = user.roles?.map((r: any) => r.name.toLowerCase()) || [];
  return roleNames.includes('admin') || roleNames.includes('client administrator');
}

const fetchEvents = async (page = 1, limit = 10) => {
  const user = getUserFromCookie();
  const role = isAdminUser(user) ? 'admin' : 'subscriber';
  const response = await fetchWithAuth(`/api/events?page=${page}&limit=${limit}&role=${role}`);
  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.error || "Failed to fetch events");
  }
  return response.json();
};

const createEvent = async (eventData: any) => {
  const response = await fetchWithAuth("/api/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(eventData),
  });
  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.error || "Failed to create event");
  }
  return response.json();
};

const updateEvent = async (eventData: any) => {
  const response = await fetchWithAuth("/api/events", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(eventData),
  });
  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.error || "Failed to update event");
  }
  return response.json();
};

const deleteEvent = async (id: string | number) => {
  const response = await fetchWithAuth(`/api/events?id=${id}`, { method: "DELETE" });
  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.error || "Failed to delete event");
  }
  return response.json();
};

const fetchSponsorsForEvent = async (eventId: string | number): Promise<Sponsor[]> => {
  const response = await fetchWithAuth(`/api/sponsors?event_id=${eventId}`);
  if (!response.ok) return [];
  const data = await response.json();
  return data.data || [];
};

const fetchScrapeLogsForEvent = async (eventId: string | number): Promise<ScrapeLog[]> => {
  const response = await fetchWithAuth(`/api/scrape-logs?event_id=${eventId}&limit=10`);
  if (!response.ok) return [];
  const data = await response.json();
  return data.data || [];
};

const scrapeEvent = async (eventId: string | number) => {
  const response = await fetchWithAuth("/api/scrape", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event_id: eventId }),
  });
  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.error || "Failed to scrape sponsors");
  }
  return response.json();
};

// Normalize event fields from snake_case API response to consistent access
function getEventField(evt: Event, field: string): string {
  switch (field) {
    case "startDate": return evt.start_date || evt.startDate || "";
    case "endDate": return evt.end_date || evt.endDate || "";
    case "sponsorsPortalLink": return evt.sponsors_portal_link || evt.sponsorsPortalLink || "";
    default: return (evt as any)[field] || "";
  }
}

export default function EventsPage() {
  const [events, setEvents] = useState<Event[]>([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 10, total: 0 });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<Event | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [sheetEvent, setSheetEvent] = useState<Event | null>(null);
  const [sheetSponsors, setSheetSponsors] = useState<Sponsor[]>([]);
  const [sheetLogs, setSheetLogs] = useState<ScrapeLog[]>([]);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [sponsorCounts, setSponsorCounts] = useState<Record<string, number>>({});
  const [scrapingEventId, setScrapingEventId] = useState<string | number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");

  const loadEvents = useCallback(async (page = 1) => {
    try {
      const data = await fetchEvents(page, pagination.limit);
      setEvents(data.data);
      setPagination((prev) => ({ ...prev, page, total: data.pagination.total }));
    } catch (error: any) {
      toast.error(error.message || "Failed to load events");
    }
  }, [pagination.limit]);

  useEffect(() => {
    loadEvents();
  }, []);

  // Load sponsor counts for all events in a single API call
  useEffect(() => {
    const loadCounts = async () => {
      try {
        const response = await fetchWithAuth("/api/sponsors?limit=10000");
        if (!response.ok) { setSponsorCounts({}); return; }
        const data = await response.json();
        const allSponsors: Sponsor[] = data.data || [];
        const counts: Record<string, number> = {};
        for (const sp of allSponsors) {
          const key = String(sp.event_id);
          counts[key] = (counts[key] || 0) + 1;
        }
        setSponsorCounts(counts);
      } catch {
        setSponsorCounts({});
      }
    };
    if (events.length > 0) loadCounts();
  }, [events]);

  const openSheet = async (evt: Event) => {
    setSheetEvent(evt);
    setSheetLoading(true);
    setSheetLogs([]);
    try {
      const [sponsors, logs] = await Promise.all([
        fetchSponsorsForEvent(evt.id),
        fetchScrapeLogsForEvent(evt.id),
      ]);
      setSheetSponsors(sponsors);
      setSheetLogs(logs);
    } catch {
      setSheetSponsors([]);
      setSheetLogs([]);
    } finally {
      setSheetLoading(false);
    }
  };

  const handleScrape = async (evt: Event) => {
    setScrapingEventId(evt.id);
    try {
      const result = await scrapeEvent(evt.id);
      const { changes } = result;
      const totalChanges = changes.added + changes.modified + changes.removed;
      if (totalChanges > 0) {
        toast.success(`Scrape complete: ${changes.added} added, ${changes.modified} updated, ${changes.removed} removed`);
      } else {
        toast.success("Scrape complete: no changes detected");
      }
      // Refresh sponsor counts and logs
      const [sponsors, logs] = await Promise.all([
        fetchSponsorsForEvent(evt.id),
        fetchScrapeLogsForEvent(evt.id),
      ]);
      setSponsorCounts((prev) => ({ ...prev, [String(evt.id)]: sponsors.length }));
      // If sheet is open for this event, refresh it
      if (sheetEvent && String(sheetEvent.id) === String(evt.id)) {
        setSheetSponsors(sponsors);
        setSheetLogs(logs);
      }
    } catch (error: any) {
      toast.error(error.message || "Scrape failed");
    } finally {
      setScrapingEventId(null);
    }
  };

  const openCreate = () => { setEditingEvent(null); setForm(emptyForm); setDialogOpen(true); };
  const openEdit = (evt: Event) => {
    setEditingEvent(evt);
    setForm({
      name: evt.name,
      description: evt.description,
      startDate: getEventField(evt, "startDate"),
      endDate: getEventField(evt, "endDate"),
      location: evt.location,
      sponsorsPortalLink: getEventField(evt, "sponsorsPortalLink"),
      status: evt.status,
    });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!form.name || !form.startDate || !form.endDate) { toast.error("Name and dates are required"); return; }
    try {
      if (editingEvent) {
        await updateEvent({
          id: editingEvent.id,
          name: form.name,
          description: form.description,
          start_date: form.startDate,
          end_date: form.endDate,
          location: form.location,
          sponsors_portal_link: form.sponsorsPortalLink,
          status: form.status,
        });
        // Refresh the events list to get updated data
        await loadEvents(pagination.page);
        toast.success("Event updated successfully");
      } else {
        const newEvent = await createEvent({
          name: form.name,
          description: form.description,
          start_date: form.startDate,
          end_date: form.endDate,
          location: form.location,
          sponsors_portal_link: form.sponsorsPortalLink,
          status: form.status,
        });
        setEvents((prev) => [...prev, newEvent]);
        toast.success("Event created successfully");
      }
      setDialogOpen(false);
    } catch (error: any) {
      toast.error(error.message || "Failed to save event");
    }
  };

  const handleDelete = async (id: string | number) => {
    try {
      await deleteEvent(id);
      setEvents((prev) => prev.filter((e) => e.id !== id));
      toast.success("Event deleted");
    } catch (error: any) {
      toast.error(error.message || "Failed to delete event");
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await loadEvents(pagination.page);
      toast.success("Events refreshed");
    } catch {
      toast.error("Failed to refresh events");
    } finally {
      setRefreshing(false);
    }
  };

  const handlePageChange = (newPage: number) => {
    loadEvents(newPage);
  };

  const totalPages = Math.ceil(pagination.total / pagination.limit);

  const filteredEvents = events.filter((evt) => {
    if (filterStatus !== "all" && evt.status !== filterStatus) return false;
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      return evt.name.toLowerCase().includes(query) || evt.location.toLowerCase().includes(query);
    }
    return true;
  });

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Events</h1>
          <p className="text-muted-foreground">Manage your events and their sponsor portal links.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={handleRefresh} disabled={refreshing}>
            {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </Button>
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button onClick={openCreate}><Plus className="h-4 w-4 mr-2" />Add Event</Button>
            </DialogTrigger>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>{editingEvent ? "Edit Event" : "Create Event"}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 mt-2">
              <div className="space-y-2"><Label>Name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div className="space-y-2"><Label>Description</Label><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={3} /></div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2"><Label>Start Date</Label><Input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></div>
                <div className="space-y-2"><Label>End Date</Label><Input type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></div>
              </div>
              <div className="space-y-2"><Label>Location</Label><Input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></div>
              <div className="space-y-2"><Label>Sponsors Portal Link</Label><Input value={form.sponsorsPortalLink} onChange={(e) => setForm({ ...form, sponsorsPortalLink: e.target.value })} placeholder="https://event.com/sponsors" /></div>
              <div className="space-y-2">
                <Label>Status</Label>
                <select className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as Event["status"] })}>
                  <option>Active</option><option>Upcoming</option><option>Completed</option>
                </select>
              </div>
              <Button onClick={handleSave} className="w-full">{editingEvent ? "Update Event" : "Create Event"}</Button>
            </div>
          </DialogContent>
        </Dialog>
        </div>
      </div>

      <Card>
        <CardContent className="pt-4 pb-4">
          <div className="flex flex-wrap items-center gap-3">
            <select className="rounded-md border border-input bg-background px-3 py-2 text-sm min-w-[150px]" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
              <option value="all">All Status</option>
              <option value="Active">Active</option>
              <option value="Upcoming">Upcoming</option>
              <option value="Completed">Completed</option>
            </select>
            <Input placeholder="Search by event name or location..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="flex-1 min-w-[300px]" />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Dates</TableHead>
                <TableHead>Location</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Sponsors</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredEvents.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                    {events.length === 0 ? "No events found. Create one to get started." : "No events match your filters."}
                  </TableCell>
                </TableRow>
              ) : (
                filteredEvents.map((evt) => {
                  const count = sponsorCounts[String(evt.id)] ?? 0;
                  const isScraping = scrapingEventId === evt.id;
                  const portalLink = getEventField(evt, "sponsorsPortalLink");
                  return (
                    <TableRow key={evt.id}>
                      <TableCell className="font-medium">{evt.name}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {getEventField(evt, "startDate")} - {getEventField(evt, "endDate")}
                      </TableCell>
                      <TableCell className="text-sm">{evt.location}</TableCell>
                      <TableCell><Badge className={statusColors[evt.status]} variant="outline">{evt.status}</Badge></TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <Button variant="ghost" size="sm" className="gap-1 text-primary" onClick={() => openSheet(evt)}>
                            <Eye className="h-3.5 w-3.5" />
                            {count} sponsors
                          </Button>
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          {portalLink && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleScrape(evt)}
                              disabled={isScraping}
                              title="Scrape sponsors from portal"
                            >
                              {isScraping ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <RefreshCw className="h-4 w-4" />
                              )}
                            </Button>
                          )}
                          <Button variant="ghost" size="icon" onClick={() => openEdit(evt)}><Pencil className="h-4 w-4" /></Button>
                          <AlertDialog>
                            <AlertDialogTrigger asChild><Button variant="ghost" size="icon"><Trash2 className="h-4 w-4 text-destructive" /></Button></AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Delete &quot;{evt.name}&quot;?</AlertDialogTitle>
                                <AlertDialogDescription>This action cannot be undone. All associated sponsor data will be removed.</AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                <AlertDialogAction onClick={() => handleDelete(evt.id)}>Delete</AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <Button variant="outline" size="sm" disabled={pagination.page <= 1} onClick={() => handlePageChange(pagination.page - 1)}>
            Previous
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {pagination.page} of {totalPages}
          </span>
          <Button variant="outline" size="sm" disabled={pagination.page >= totalPages} onClick={() => handlePageChange(pagination.page + 1)}>
            Next
          </Button>
        </div>
      )}

      <Sheet open={!!sheetEvent} onOpenChange={(open) => { if (!open) setSheetEvent(null); }}>
        <SheetContent className="sm:max-w-lg overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{sheetEvent?.name} - Sponsors</SheetTitle>
          </SheetHeader>
          <div className="mt-4 space-y-3">
            {sheetLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : sheetSponsors.length === 0 ? (
              <div className="text-center py-8">
                <p className="text-sm text-muted-foreground mb-3">No sponsors tracked for this event.</p>
                {sheetEvent && getEventField(sheetEvent, "sponsorsPortalLink") && (
                  <Button
                    size="sm"
                    onClick={() => { if (sheetEvent) handleScrape(sheetEvent); }}
                    disabled={scrapingEventId === sheetEvent?.id}
                  >
                    {scrapingEventId === sheetEvent?.id ? (
                      <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Scraping...</>
                    ) : (
                      <><RefreshCw className="h-4 w-4 mr-2" />Scrape Sponsors</>
                    )}
                  </Button>
                )}
              </div>
            ) : (
              <>
                {sheetEvent && getEventField(sheetEvent, "sponsorsPortalLink") && (
                  <div className="flex justify-end mb-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => { if (sheetEvent) handleScrape(sheetEvent); }}
                      disabled={scrapingEventId === sheetEvent?.id}
                    >
                      {scrapingEventId === sheetEvent?.id ? (
                        <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Scraping...</>
                      ) : (
                        <><RefreshCw className="h-4 w-4 mr-2" />Re-scrape</>
                      )}
                    </Button>
                  </div>
                )}
                {sheetSponsors.map((sp) => (
                  <div key={sp.id} className={cn("flex items-center gap-3 rounded-lg border p-3", sp.changed && "border-destructive/40 bg-destructive/5")}>
                    <div className="h-10 w-10 rounded-md bg-muted flex items-center justify-center text-sm font-bold text-muted-foreground shrink-0">
                      {sp.name.charAt(0)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-sm truncate">{sp.name}</span>
                        {sp.tier && <Badge className={cn("text-xs", tierColors[sp.tier] || "bg-gray-100 text-gray-600 border-gray-300")} variant="outline">{sp.tier}</Badge>}
                        {sp.changed && <Badge variant="destructive" className="text-xs gap-1"><AlertCircle className="h-3 w-3" />Changed</Badge>}
                      </div>
                      <div className="flex items-center gap-3 mt-1">
                        {sp.website_url && (
                          <a href={sp.website_url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline inline-flex items-center gap-1 text-xs">
                            {sp.website_url.replace(/^https?:\/\//, "")} <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        <span className="text-xs text-muted-foreground">Updated {sp.updated_at ? new Date(sp.updated_at).toLocaleDateString() : "N/A"}</span>
                      </div>
                    </div>
                  </div>
                ))}

                {/* Scrape History */}
                {sheetLogs.length > 0 && (
                  <div className="mt-6 pt-4 border-t">
                    <div className="flex items-center gap-2 mb-3">
                      <History className="h-4 w-4 text-muted-foreground" />
                      <span className="text-sm font-medium">Scrape History</span>
                    </div>
                    <div className="space-y-2">
                      {sheetLogs.map((log) => (
                        <div key={log.id} className="flex items-start gap-2 text-xs">
                          <div className={cn("mt-1 h-2 w-2 rounded-full flex-shrink-0", log.changes_detected ? "bg-destructive" : "bg-muted-foreground/30")} />
                          <div className="flex-1 min-w-0">
                            <p className="text-muted-foreground">{log.summary}</p>
                            <div className="flex items-center gap-2 mt-0.5">
                              <span className="text-muted-foreground/70">{new Date(log.scraped_at).toLocaleString()}</span>
                              {log.sponsors_found != null && (
                                <span className="text-muted-foreground/70">{log.sponsors_found} found</span>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
