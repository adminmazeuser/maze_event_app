"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Users, UserCheck, UserX } from "lucide-react";
import { Subscriber } from "@/lib/services/users";

export default function SubscribersPage() {
  const [subscribers, setSubscribers] = useState<Subscriber[]>([]);
  const [filteredSubscribers, setFilteredSubscribers] =
    useState<Subscriber[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    const loadUsers = async () => {
      try {
        const res = await fetch("/api/auth/users");
        if (!res.ok) throw new Error("Failed to fetch users");
        const data = await res.json();
        // Ensure data is always an array
        const usersList = Array.isArray(data) ? data : (data?.users || data?.data || []);
        setSubscribers(usersList);
        setFilteredSubscribers(usersList);
      } catch (error) {
        console.error("Failed to load subscribers:", error);
        setSubscribers([]);
        setFilteredSubscribers([]);
      } finally {
        setLoading(false);
      }
    };

    loadUsers();
  }, []);

  useEffect(() => {
    const handleSearch = async () => {
      if (!searchTerm.trim()) {
        // If search is empty, show all subscribers
        setFilteredSubscribers(subscribers);
        return;
      }

      try {
        const res = await fetch(`/api/auth/users?search=${encodeURIComponent(searchTerm)}`);
        if (!res.ok) throw new Error("Failed to search users");
        const data = await res.json();
        const usersList = Array.isArray(data) ? data : (data?.users || data?.data || []);
        setFilteredSubscribers(usersList);
      } catch (error) {
        console.error("Failed to search subscribers:", error);
        // Fallback to local filtering
        const filtered = subscribers.filter(
          (sub) =>
            sub.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
            sub.email.toLowerCase().includes(searchTerm.toLowerCase())
        );
        setFilteredSubscribers(filtered);
      }
    };

    const debounceTimer = setTimeout(handleSearch, 300);
    return () => clearTimeout(debounceTimer);
  }, [searchTerm, subscribers]);

  const activeCount = subscribers.filter((sub) => sub.status === "Active").length;
  const inactiveCount = subscribers.filter(
    (sub) => sub.status === "Inactive"
  ).length;

  return (
    <div className="flex h-[calc(100dvh-80px)] flex-col gap-8 overflow-y-auto p-6">
      {/* Header */}
      <div className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">Subscribers</h1>
        <p className="text-muted-foreground">
          Manage and monitor all subscribers.
        </p>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              Total Subscribers
            </CardTitle>
            <Users className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{subscribers.length}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Active</CardTitle>
            <UserCheck className="h-4 w-4 text-green-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">
              {activeCount}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Inactive</CardTitle>
            <UserX className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{inactiveCount}</div>
          </CardContent>
        </Card>
      </div>

      {/* Subscribers Table */}
      <Card className="flex-1 min-h-0 overflow-hidden flex flex-col">
        <CardHeader className="flex-none">
          <CardTitle>All Subscribers</CardTitle>
          <div className="mt-4 flex justify-end">
            <Input
              placeholder="Search..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="max-w-sm"
            />
          </div>
        </CardHeader>
        <CardContent className="flex-1 min-h-0 overflow-hidden p-0">
          <div className="h-full min-h-0 overflow-x-auto overflow-y-auto">
            <Table containerClassName="overflow-visible">
              <TableHeader className="sticky top-0 z-20 bg-background border-b">
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  {/* <TableHead>Plan</TableHead> */}
                  <TableHead>Events Access</TableHead>
                  <TableHead>Joined</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8">
                      Loading subscribers...
                    </TableCell>
                  </TableRow>
                ) : filteredSubscribers.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8">
                      No subscribers found
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredSubscribers.map((subscriber) => (
                    <TableRow key={subscriber.id}>
                      <TableCell className="font-medium">
                        {subscriber.name}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {subscriber.email}
                      </TableCell>
                      {/* <TableCell>
                        <Badge
                          variant={
                            subscriber.plan === "Enterprise"
                              ? "destructive"
                              : subscriber.plan === "Pro"
                                ? "default"
                                : "secondary"
                          }
                        >
                          {subscriber.plan}
                        </Badge>
                      </TableCell> */}
                      <TableCell>{subscriber.eventsAccess} events</TableCell>
                      <TableCell>{subscriber.joined}</TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            subscriber.status === "Active"
                              ? "default"
                              : "outline"
                          }
                        >
                          {subscriber.status}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
