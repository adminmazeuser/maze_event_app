"use client";

import { useState, useEffect } from "react";
import { User, Bell, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Card } from "@/components/ui/card";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";

interface UserProfile {
  name: string;
  email: string;
  role: string;
  plan: string;
  eventsAccessible: number;
  subscribedEvents: Array<{
    id: string;
    name: string;
    isFree: boolean;
  }>;
}

export default function ProfilePage() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [displayName, setDisplayName] = useState("");
  const [emailAlerts, setEmailAlerts] = useState(false);
  const [whatsappAlerts, setWhatsappAlerts] = useState(false);

  useEffect(() => {
    // Fetch user profile data
    const fetchUserProfile = async () => {
      try {
        const response = await fetch("/api/auth/me");
        if (!response.ok) throw new Error("Failed to fetch user profile");
        
        const userData = await response.json();
        
        // Mock data for profile - in production this would come from the API
        const profileData: UserProfile = {
          name: userData.name || "Admin User",
          email: userData.email || "admin@mailinator.com",
          role: userData.roles?.[0]?.name === "Admin" ? "Admin" : "Subscriber",
          plan: "Free",
          eventsAccessible: 2,
          subscribedEvents: [
            {
              id: "1",
              name: "TechConnect Summit 2026",
              isFree: true,
            },
            {
              id: "2",
              name: "FinTech World 2025",
              isFree: true,
            },
          ],
        };
        
        setUser(profileData);
        setDisplayName(profileData.name);
      } catch (error) {
        console.error("Error fetching user profile:", error);
        // Set default user data on error
        const defaultUser: UserProfile = {
          name: "Admin User",
          email: "admin@mailinator.com",
          role: "Admin",
          plan: "Free",
          eventsAccessible: 2,
          subscribedEvents: [
            {
              id: "1",
              name: "TechConnect Summit 2026",
              isFree: true,
            },
            {
              id: "2",
              name: "FinTech World 2025",
              isFree: true,
            },
          ],
        };
        setUser(defaultUser);
        setDisplayName(defaultUser.name);
      } finally {
        setLoading(false);
      }
    };

    fetchUserProfile();
  }, []);

  const handleSaveChanges = () => {
    if (user) {
      setUser({
        ...user,
        name: displayName,
      });
      // Here you would typically make an API call to save changes
    }
  };

  const handleSaveAlertPreferences = () => {
    // Here you would typically make an API call to save alert preferences
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <p className="text-muted-foreground">Loading profile...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex items-center justify-center h-screen">
        <p className="text-destructive">Failed to load profile</p>
      </div>
    );
  }

  const avatarLetter = user.email.charAt(0).toUpperCase();

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      {/* <div className="border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Avatar className="h-12 w-12 ring-2 ring-border">
              <AvatarFallback className="bg-primary text-primary-foreground font-semibold">
                {avatarLetter}
              </AvatarFallback>
            </Avatar>
            <div>
              <p className="text-sm font-semibold text-muted-foreground">
                {user.role} User
              </p>
              <p className="text-sm text-foreground">{user.email}</p>
            </div>
          </div>
          <Badge className="bg-primary text-primary-foreground">{user.role}</Badge>
        </div>
      </div> */}

      {/* Main Content */}
      <div className="max-w-6xl mx-auto px-4 py-4">
        {/* Page Title */}
        <div className="mb-4">
          <h1 className="text-2xl font-bold text-foreground">Profile</h1>
          <p className="text-sm text-muted-foreground">
            Manage your account details and notification preferences.
          </p>
        </div>

        <div className="space-y-4 w-[70%]">
          {/* Personal Information Section */}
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
                  value={user.email}
                  disabled
                  className="mt-2"
                />
                <p className="text-xs text-gray-600 mt-1">
                  Email cannot be changed.
                </p>
              </div>

              <Button
                onClick={handleSaveChanges}
                className="bg-blue-600 hover:bg-blue-700 text-white"
              >
                Save Changes
              </Button>
            </div>
          </Card>

          {/* Event Alert Preferences Section */}
          <Card className="p-4">
            <div className="flex items-center gap-3 mb-3">
              <Bell className="h-5 w-5 text-foreground" />
              <h2 className="text-lg font-semibold text-foreground">
                Event Alert Preferences
              </h2>
            </div>

            <p className="text-sm text-muted-foreground mb-6">
              Choose how you&apos;d like to be notified about event sponsor changes.
            </p>

            <div className="space-y-3">
              <Card className="p-4 border">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-medium text-foreground">
                      Email Alerts
                    </span>
                  </div>
                  <Switch
                    checked={emailAlerts}
                    onCheckedChange={setEmailAlerts}
                  />
                </div>
              </Card>

              <Card className="p-4 border">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-medium text-foreground">
                      WhatsApp Alerts
                    </span>
                  </div>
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

          {/* Account Details Section */}
          <Card className="p-4">
            <div className="flex items-center gap-3 mb-3">
              <Settings className="h-5 w-5 text-foreground" />
              <h2 className="text-lg font-semibold text-foreground">
                Account Details
              </h2>
            </div>

            <div className="space-y-4">
              <div className="flex justify-between items-center py-3 border-b">
                <span className="text-sm text-muted-foreground">Role</span>
                <span className="text-sm font-medium text-foreground">
                  {user.role}
                </span>
              </div>

              <div className="flex justify-between items-center py-3 border-b">
                <span className="text-sm text-muted-foreground">
                  Current Plan
                </span>
                <Badge className="bg-blue-100 text-blue-600 hover:bg-blue-100">
                  {user.plan}
                </Badge>
              </div>

              <div className="flex justify-between items-center py-3">
                <span className="text-sm text-muted-foreground">
                  Events Accessible
                </span>
                <span className="text-sm font-medium text-foreground">
                  {user.eventsAccessible}
                </span>
              </div>
            </div>
          </Card>

          {/* Subscribed Events Section */}
          <Card className="p-4">
            <h2 className="text-lg font-semibold text-foreground mb-2">
              Subscribed Events
            </h2>
            <p className="text-sm text-muted-foreground mb-6">
              Events you currently have access to.
            </p>

            <div className="flex flex-wrap gap-3">
              {user.subscribedEvents.map((event) => (
                <Badge
                  key={event.id}
                  variant="outline"
                  className="px-4 py-2 text-sm"
                >
                  {event.name}
                  {event.isFree && (
                    <span className="ml-2 bg-blue-100 text-blue-600 px-2 py-0.5 rounded text-xs font-semibold">
                      {user.plan}
                    </span>
                  )}
                </Badge>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
