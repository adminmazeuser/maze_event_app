"use client";

import { useEffect, useMemo, useState } from "react";
import { Bell, Calendar, MapPin, Settings, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { isAdminRole } from "@/lib/roleUtils";
import { eventsApiUrl } from "@/lib/eventsApi";

interface RoleEntry {
  id: number;
  name: string;
  clientId?: number;
}

interface MeUser {
  id: string;
  email: string;
  name: string;
  roles: RoleEntry[];
  companyId?: string;
  companyName?: string;
}

interface MeResponse {
  user: MeUser;
}

interface SubscribedSponsor {
  id: number;
  user_id: number;
  event: {
    id: number;
    name: string;
    description?: string;
    start_date?: string;
    end_date?: string;
    location?: string;
    status?: string;
    user_id: number;
  };
}

interface EventSummary {
  id: number;
  name: string;
  start_date?: string;
  end_date?: string;
  location?: string;
  status?: string;
}

export default function ProfilePage() {
  const [me, setMe] = useState<MeUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Editable fields seeded from /api/auth/me
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [initialProfile, setInitialProfile] = useState({
    displayName: "",
    email: "",
  });

  // Future alert preferences — wired up locally for now
  const [emailAlerts, setEmailAlerts] = useState(false);
  const [whatsappAlerts, setWhatsappAlerts] = useState(false);

  // Subscriber-only data
  const [subscribedEvents, setSubscribedEvents] = useState<EventSummary[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);

  useEffect(() => {
    const fetchMe = async () => {
      try {
        const res = await fetch("/api/auth/me");
        if (!res.ok) throw new Error("Failed to fetch user profile");
        const data = (await res.json()) as MeResponse;
        const u = data.user;
        setMe(u);
        setDisplayName(u.name || "");
        setEmail(u.email || "");
        setInitialProfile({
          displayName: u.name || "",
          email: u.email || "",
        });
      } catch (err) {
        console.error("Failed to fetch profile", err);
      } finally {
        setLoading(false);
      }
    };
    fetchMe();
  }, []);

  const isAdmin = me ? isAdminRole(me.roles) : false;

  // Subscribers only: load the events they're subscribed to.
  useEffect(() => {
    if (!me || isAdmin) return;
    const fetchSubscribed = async () => {
      setEventsLoading(true);
      try {
        const res = await fetch(eventsApiUrl("subscriber", "limit=100"));
        if (!res.ok) return;
        const data = await res.json();
        const rows: SubscribedSponsor[] = data.data || [];
        const userId = String(me.id);
        const seen = new Set<number>();
        const mine: EventSummary[] = [];
        for (const row of rows) {
          if (!row.event) continue;
          if (String(row.event.user_id) !== userId) continue;
          if (seen.has(row.event.id)) continue;
          seen.add(row.event.id);
          mine.push({
            id: row.event.id,
            name: row.event.name,
            start_date: row.event.start_date,
            end_date: row.event.end_date,
            location: row.event.location,
            status: row.event.status,
          });
        }
        setSubscribedEvents(mine);
      } catch (err) {
        console.error("Failed to load subscribed events", err);
      } finally {
        setEventsLoading(false);
      }
    };
    fetchSubscribed();
  }, [me, isAdmin]);

  const isProfileDirty = useMemo(() => {
    return (
      displayName.trim() !== initialProfile.displayName.trim() ||
      email.trim() !== initialProfile.email.trim()
    );
  }, [displayName, email, initialProfile.displayName, initialProfile.email]);

  const handleSaveChanges = async () => {
    if (!me) return;
    if (!isProfileDirty) return;

    setSaving(true);
    try {
      const payload = {
        id: me.id,
        email: email.trim(),
        username: displayName.trim(),
        user_fields: [],
      };

      const res = await fetch(`/api/auth/users/${encodeURIComponent(me.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => null);
        console.error("Failed to update profile:", err);
        return;
      }

      setMe((prev) =>
        prev
          ? {
              ...prev,
              name: payload.username,
              email: payload.email,
            }
          : prev,
      );
      setInitialProfile({
        displayName: payload.username,
        email: payload.email,
      });
    } catch (err) {
      console.error("Failed to update profile", err);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAlertPreferences = () => {
    // TODO: persist emailAlerts / whatsappAlerts via API
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <p className="text-muted-foreground">Loading profile...</p>
      </div>
    );
  }

  if (!me) {
    return (
      <div className="flex items-center justify-center h-screen">
        <p className="text-destructive">Failed to load profile</p>
      </div>
    );
  }

  const roleNames = me.roles?.map((r) => r.name) ?? [];
  const roleLabel = roleNames.length > 1 ? "Roles" : "Role";

  return (
    <div className="flex h-[calc(100dvh-64px)] flex-col bg-background overflow-y-auto">
      {/* Fixed page heading */}
      <div className="flex-none bg-background">
        <div className="max-w-6xl mx-auto px-4 py-4">
          <h1 className="text-2xl font-bold text-foreground">Profile</h1>
          <p className="text-sm text-muted-foreground">
            Manage your account details and notification preferences.
          </p>
        </div>
      </div>

      {/* Scrollable content */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-6xl mx-auto px-4 py-4">
          <div className="space-y-4 w-[70%]">
          {/* Personal Information */}
          <Card className="p-4">
            <div className="flex items-center gap-3 mb-3">
              <User className="h-5 w-5 text-foreground" />
              <h2 className="text-lg font-semibold text-foreground">
                Personal Information
              </h2>
            </div>

            <div className="space-y-3">
              <div>
                <Label htmlFor="displayName" className="text-sm font-medium">
                  Display Name
                </Label>
                <Input
                  id="displayName"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="mt-2"
                />
              </div>

              <div>
                <Label htmlFor="email" className="text-sm font-medium">
                  Email
                </Label>
                <Input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-2"
                />
              </div>

              <Button
                onClick={handleSaveChanges}
                className="bg-blue-600 hover:bg-blue-700 text-white"
                disabled={!isProfileDirty || saving}
              >
                {saving ? "Saving..." : "Save Changes"}
              </Button>
            </div>
          </Card>

          {/* Alert Preferences */}
          <Card className="p-4">
            <div className="flex items-center gap-3 mb-3">
              <Bell className="h-5 w-5 text-foreground" />
              <h2 className="text-lg font-semibold text-foreground">
                Event Alert Preferences
              </h2>
            </div>

            <p className="text-sm text-muted-foreground mb-6">
              Choose how you&apos;d like to be notified about event sponsor
              changes.
            </p>

            <div className="space-y-3">
              <Card className="p-4 border">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-foreground">
                    Email Alerts
                  </span>
                  <Switch
                    checked={emailAlerts}
                    onCheckedChange={setEmailAlerts}
                  />
                </div>
              </Card>

              <Card className="p-4 border">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-foreground">
                    WhatsApp Alerts
                  </span>
                  <Switch
                    checked={whatsappAlerts}
                    onCheckedChange={setWhatsappAlerts}
                  />
                </div>
              </Card>
            </div>

            <Button
              onClick={handleSaveAlertPreferences}
              className="mt-6 bg-blue-600 hover:bg-blue-700 text-white"
            >
              Save Alert Preferences
            </Button>
          </Card>

          {/* Account Details */}
          <Card className="p-4">
            <div className="flex items-center gap-3 mb-3">
              <Settings className="h-5 w-5 text-foreground" />
              <h2 className="text-lg font-semibold text-foreground">
                Account Details
              </h2>
            </div>

            <div className="space-y-4">
              <div className="flex justify-between items-start py-3 gap-4">
                <span className="text-sm text-muted-foreground">
                  {roleLabel}
                </span>
                <div className="flex flex-wrap justify-end gap-1.5">
                  {roleNames.length === 0 ? (
                    <span className="text-sm font-medium text-foreground">
                      —
                    </span>
                  ) : (
                    roleNames.map((name) => (
                      <Badge
                        key={name}
                        variant="outline"
                        className="text-xs font-medium"
                      >
                        {name}
                      </Badge>
                    ))
                  )}
                </div>
              </div>

              <div className="flex justify-between items-center py-3">
                <span className="text-sm text-muted-foreground">
                  Current Plan
                </span>
                <Badge className="bg-blue-100 text-blue-600 hover:bg-blue-100">
                  Free
                </Badge>
              </div>
               <div className="flex justify-between items-center py-3">
                <span className="text-sm text-muted-foreground">
                  Events Accessible
                </span>
                <p className="text-600">
                  {subscribedEvents.length}
                </p>
              </div>
            </div>
          </Card>

          {/* Subscribed Events — subscriber-only */}
          {!isAdmin && (
            <Card className="p-4">
              <h2 className="text-lg font-semibold text-foreground mb-2">
                Subscribed Events ({subscribedEvents.length})
              </h2>
              <p className="text-sm text-muted-foreground mb-6">
                Events you currently have access to.
              </p>

              {eventsLoading ? (
                <p className="text-sm text-muted-foreground">
                  Loading events…
                </p>
              ) : subscribedEvents.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  You haven&apos;t subscribed to any events yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {subscribedEvents.map((evt) => (
                    <div
                      key={evt.id}
                      className="flex items-center justify-between rounded-md border p-3 gap-3"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-sm truncate">
                          {evt.name}
                        </p>
                        {(evt.start_date || evt.location) && (
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-xs text-muted-foreground">
                            {evt.start_date && (
                              <span className="flex items-center gap-1">
                                <Calendar className="h-3 w-3" />
                                {evt.start_date}
                                {evt.end_date &&
                                evt.end_date !== evt.start_date
                                  ? ` – ${evt.end_date}`
                                  : ""}
                              </span>
                            )}
                            {evt.location && (
                              <span className="flex items-center gap-1">
                                <MapPin className="h-3 w-3" />
                                {evt.location}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      {evt.status && (
                        <Badge
                          variant="outline"
                          className="text-xs shrink-0"
                        >
                          {evt.status}
                        </Badge>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}
        </div>
        </div>
      </div>
    </div>
  );
}
