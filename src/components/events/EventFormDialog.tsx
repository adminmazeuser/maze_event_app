"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";

interface AdminEvent {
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
  status: string;
  created_at?: string;
  createdAt?: string;
  isFree?: boolean;
}

interface EventFormData {
  name: string;
  description: string;
  startDate: string;
  endDate: string;
  location: string;
  sponsorsPortalLink: string;
  status: string;
  isFree: boolean;
}

interface EventFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingEvent: AdminEvent | null;
  onSave: (formData: EventFormData) => Promise<void>;
}

const emptyForm: EventFormData = {
  name: "",
  description: "",
  startDate: "",
  endDate: "",
  location: "",
  sponsorsPortalLink: "",
  status: "Upcoming",
  isFree: true,
};

function getEventField(evt: AdminEvent, field: string): string {
  switch (field) {
    case "startDate":
      return evt.start_date || evt.startDate || "";
    case "endDate":
      return evt.end_date || evt.endDate || "";
    case "sponsorsPortalLink":
      return evt.sponsors_portal_link || evt.sponsorsPortalLink || "";
    default:
      return (evt as any)[field] || "";
  }
}

function getTodayLocalISO(): string {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getDerivedStatus(startDate: string, endDate: string): string | null {
  if (!startDate || !endDate) return null;
  const today = getTodayLocalISO();
  if (today < startDate) return "Upcoming";
  if (today > endDate) return "Completed";
  return "Active";
}

export function EventFormDialog({
  open,
  onOpenChange,
  editingEvent,
  onSave,
}: EventFormDialogProps) {
  const [form, setForm] = useState<EventFormData>(emptyForm);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && editingEvent) {
      setForm({
        // Database fields can be null; form inputs need strings
        name: editingEvent.name ?? "",
        description: editingEvent.description ?? "",
        startDate: getEventField(editingEvent, "startDate"),
        endDate: getEventField(editingEvent, "endDate"),
        location: editingEvent.location ?? "",
        sponsorsPortalLink: getEventField(editingEvent, "sponsorsPortalLink"),
        status: editingEvent.status ?? "",
        isFree: editingEvent.isFree ?? false,
      });
    } else if (open) {
      setForm(emptyForm);
    }
  }, [open, editingEvent]);

  const handleSave = async () => {
    if (!form.name || !form.startDate || !form.endDate) {
      toast.error("Name and dates are required");
      return;
    }

    if (form.endDate < form.startDate) {
      toast.error("End Date cannot be earlier than Start Date");
      return;
    }

    setSaving(true);
    try {
      await onSave(form);
      onOpenChange(false);
    } catch (error: any) {
      toast.error(error.message || "Failed to save event");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] max-w-lg sm:max-w-lg md:max-w-xl lg:max-w-2xl max-h-[90vh] flex flex-col p-0 gap-0">
        <DialogHeader className="flex-none px-6 pt-6 pb-4 border-b">
          <DialogTitle>
            {editingEvent ? "Edit Event" : "Create Event"}
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4">
          <div className="space-y-4">
            <div className="space-y-2">
              <Label className="font-semibold text-foreground">Name</Label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label className="font-semibold text-foreground">Description</Label>
              <Textarea
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                rows={3}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="event-start-date" className="font-semibold text-foreground">Start Date</Label>
                <DatePicker
                  id="event-start-date"
                  placeholder="Select start date"
                  value={form.startDate}
                  onChange={(startDate) => {
                    setForm((prev) => {
                      // Clear End Date if it now falls before the new Start Date
                      const endDate =
                        prev.endDate && prev.endDate < startDate
                          ? ""
                          : prev.endDate;
                      const derived = getDerivedStatus(startDate, endDate);
                      return {
                        ...prev,
                        startDate,
                        endDate,
                        status: derived ?? prev.status,
                      };
                    });
                  }}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="event-end-date" className="font-semibold text-foreground">End Date</Label>
                <DatePicker
                  id="event-end-date"
                  placeholder="Select end date"
                  value={form.endDate}
                  minDate={form.startDate || undefined}
                  defaultMonth={form.startDate || undefined}
                  onChange={(endDate) => {
                    // Reject any value earlier than the Start Date
                    if (endDate && form.startDate && endDate < form.startDate) {
                      return;
                    }
                    setForm((prev) => {
                      const derived = getDerivedStatus(prev.startDate, endDate);
                      return {
                        ...prev,
                        endDate,
                        status: derived ?? prev.status,
                      };
                    });
                  }}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label className="font-semibold text-foreground">Location</Label>
              <Input
                value={form.location}
                onChange={(e) =>
                  setForm({ ...form, location: e.target.value })
                }
              />
            </div>
            <div className="space-y-2">
              <Label className="font-semibold text-foreground">Sponsors Portal Link</Label>
              <Input
                value={form.sponsorsPortalLink}
                onChange={(e) =>
                  setForm({ ...form, sponsorsPortalLink: e.target.value })
                }
                placeholder="https://event.com/sponsors"
              />
            </div>
            <div className="space-y-2">
              <Label className="font-semibold text-foreground">Status</Label>
              <select
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                <option>Active</option>
                <option>Upcoming</option>
                <option>Completed</option>
              </select>
            </div>
            <div className="rounded-lg border border-border bg-muted/30 p-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Free Event
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Toggle off if this is a paid event.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setForm({ ...form, isFree: !form.isFree })}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 ${
                  form.isFree ? "bg-primary" : "bg-gray-300"
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform duration-200 ${
                    form.isFree ? "translate-x-5" : "translate-x-1"
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        <div className="flex-none px-6 py-4 border-t bg-muted/20">
          <Button onClick={handleSave} className="w-full" disabled={saving}>
            {saving
              ? "Saving..."
              : editingEvent
              ? "Update Event"
              : "Create Event"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
