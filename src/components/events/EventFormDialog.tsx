"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
        name: editingEvent.name,
        description: editingEvent.description,
        startDate: getEventField(editingEvent, "startDate"),
        endDate: getEventField(editingEvent, "endDate"),
        location: editingEvent.location,
        sponsorsPortalLink: getEventField(editingEvent, "sponsorsPortalLink"),
        status: editingEvent.status,
        isFree: editingEvent.isFree ?? true,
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
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {editingEvent ? "Edit Event" : "Create Event"}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 mt-2">
          <div className="space-y-2">
            <Label>Name</Label>
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label>Description</Label>
            <Textarea
              value={form.description}
              onChange={(e) =>
                setForm({ ...form, description: e.target.value })
              }
              rows={3}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Start Date</Label>
              <Input
                type="date"
                value={form.startDate}
                onChange={(e) =>
                  setForm({ ...form, startDate: e.target.value })
                }
              />
            </div>
            <div className="space-y-2">
              <Label>End Date</Label>
              <Input
                type="date"
                value={form.endDate}
                onChange={(e) => setForm({ ...form, endDate: e.target.value })}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label>Location</Label>
            <Input
              value={form.location}
              onChange={(e) => setForm({ ...form, location: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label>Sponsors Portal Link</Label>
            <Input
              value={form.sponsorsPortalLink}
              onChange={(e) =>
                setForm({ ...form, sponsorsPortalLink: e.target.value })
              }
              placeholder="https://event.com/sponsors"
            />
          </div>
          <div className="space-y-2">
            <Label>Status</Label>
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
          <div className="rounded-lg border border-border bg-muted/30 p-4 flex items-center justify-between">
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
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-200 ${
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
