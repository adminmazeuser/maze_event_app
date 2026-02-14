"use client";

import { useState, useEffect } from "react";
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
import { sampleEvents, getEventSponsors, type Event } from "@/lib/sample-data";
import { Plus, Pencil, Trash2, ExternalLink, Eye, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const tierColors: Record<string, string> = {
  Gold: "bg-yellow-100 text-yellow-800 border-yellow-300",
  Silver: "bg-gray-100 text-gray-600 border-gray-300",
  Bronze: "bg-orange-100 text-orange-800 border-orange-300",
};

const statusColors: Record<string, string> = {
  Active: "bg-green-100 text-green-800 border-green-200",
  Upcoming: "bg-blue-100 text-blue-800 border-blue-200",
  Completed: "bg-gray-100 text-gray-800 border-gray-200",
};

const emptyEvent: Omit<Event, "id" | "createdAt"> = {
  name: "", description: "", startDate: "", endDate: "", location: "", sponsorsPortalLink: "", status: "Upcoming",
};

const createEvent = async (eventData) => {
  try {
    const response = await fetch("/api/events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(eventData),
    });

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.error || "Failed to create event");
    }

    return await response.json();
  } catch (error) {
    console.error("Error creating event:", error);
    throw error;
  }
};

const fetchEvents = async (page = 1, limit = 10) => {
  try {
    const response = await fetch(`/api/events?page=${page}&limit=${limit}`);

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.error || "Failed to fetch events");
    }

    return await response.json();
  } catch (error) {
    console.error("Error fetching events:", error);
    throw error;
  }
};

export default function EventsPage() {
  const [events, setEvents] = useState<Event[]>([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 10, total: 0 });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<Event | null>(null);
  const [form, setForm] = useState(emptyEvent);
  const [sheetEvent, setSheetEvent] = useState<Event | null>(null);

  const loadEvents = async (page = 1) => {
    try {
      const data = await fetchEvents(page, pagination.limit);
      setEvents(data.data);
      setPagination((prev) => ({ ...prev, page, total: data.pagination.total }));
    } catch (error) {
      toast.error(error.message || "Failed to load events");
    }
  };

  useEffect(() => {
    loadEvents();
  }, []);

  const handlePageChange = (newPage: number) => {
    loadEvents(newPage);
  };

  const openCreate = () => { setEditingEvent(null); setForm(emptyEvent); setDialogOpen(true); };
  const openEdit = (evt: Event) => { setEditingEvent(evt); setForm(evt); setDialogOpen(true); };

  const handleSave = async () => {
    if (!form.name || !form.startDate || !form.endDate) { toast.error("Name and dates are required"); return; }
    try {
      if (editingEvent) {
        // Update logic here (if needed)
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
    } catch (error) {
      toast.error(error.message || "Failed to save event");
    }
  };

  const handleDelete = (id: string) => {
    setEvents((prev) => prev.filter((e) => e.id !== id));
    toast.success("Event deleted");
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Events</h1>
          <p className="text-muted-foreground">Manage your events and their sponsor portal links.</p>
        </div>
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
              {events.map((evt) => {
                const sponsors = getEventSponsors(evt.id);
                return (
                <TableRow key={evt.id}>
                  <TableCell className="font-medium">{evt.name}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{evt.startDate} - {evt.endDate}</TableCell>
                  <TableCell className="text-sm">{evt.location}</TableCell>
                  <TableCell><Badge className={statusColors[evt.status]} variant="outline">{evt.status}</Badge></TableCell>
                  <TableCell>
                    <Button variant="ghost" size="sm" className="gap-1 text-primary" onClick={() => setSheetEvent(evt)}>
                      <Eye className="h-3.5 w-3.5" />
                      {sponsors.length} sponsors
                    </Button>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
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
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Sheet open={!!sheetEvent} onOpenChange={(open) => !open && setSheetEvent(null)}>
        <SheetContent className="sm:max-w-lg overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{sheetEvent?.name} - Sponsors</SheetTitle>
          </SheetHeader>
          <div className="mt-4 space-y-3">
            {sheetEvent && getEventSponsors(sheetEvent.id).length === 0 && (
              <p className="text-sm text-muted-foreground py-4">No sponsors tracked for this event.</p>
            )}
            {sheetEvent && getEventSponsors(sheetEvent.id).map((sp) => (
              <div key={sp.id} className={cn("flex items-center gap-3 rounded-lg border p-3", sp.changed && "border-destructive/40 bg-destructive/5")}>
                <div className="h-10 w-10 rounded-md bg-muted flex items-center justify-center text-sm font-bold text-muted-foreground shrink-0">
                  {sp.name.charAt(0)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-sm truncate">{sp.name}</span>
                    <Badge className={cn("text-xs", tierColors[sp.tier])} variant="outline">{sp.tier}</Badge>
                    {sp.changed && <Badge variant="destructive" className="text-xs gap-1"><AlertCircle className="h-3 w-3" />Changed</Badge>}
                  </div>
                  <div className="flex items-center gap-3 mt-1">
                    <a href={sp.websiteUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline inline-flex items-center gap-1 text-xs">
                      {sp.websiteUrl.replace(/^https?:\/\//, "")} <ExternalLink className="h-3 w-3" />
                    </a>
                    <span className="text-xs text-muted-foreground">Updated {sp.updatedAt}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
