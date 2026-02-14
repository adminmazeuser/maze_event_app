"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { sampleEvents, sampleSponsors, getEventSponsors } from "@/lib/sample-data";
import { ExternalLink, AlertCircle, LayoutList, TableIcon, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useState, useMemo } from "react";

const tierColors: Record<string, string> = {
  Gold: "bg-yellow-100 text-yellow-800 border-yellow-300",
  Silver: "bg-gray-100 text-gray-600 border-gray-300",
  Bronze: "bg-orange-100 text-orange-800 border-orange-300",
};

export default function SponsorsPage() {
  const [view, setView] = useState<"grouped" | "table">("grouped");
  const [openEvents, setOpenEvents] = useState<string[]>(sampleEvents.filter((e) => e.status !== "Completed").map((e) => e.id));

  const [searchQuery, setSearchQuery] = useState("");
  const [filterEvent, setFilterEvent] = useState("all");
  const [filterTier, setFilterTier] = useState("all");
  const [filterChanged, setFilterChanged] = useState("all");

  const toggleEvent = (id: string) => {
    setOpenEvents((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  };

  const filteredSponsors = useMemo(() => {
    return sampleSponsors.filter((sp) => {
      if (searchQuery && !sp.name.toLowerCase().includes(searchQuery.toLowerCase())) return false;
      if (filterEvent !== "all" && sp.eventId !== filterEvent) return false;
      if (filterTier !== "all" && sp.tier !== filterTier) return false;
      if (filterChanged === "changed" && !sp.changed) return false;
      if (filterChanged === "unchanged" && sp.changed) return false;
      return true;
    });
  }, [searchQuery, filterEvent, filterTier, filterChanged]);

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Sponsors</h1>
          <p className="text-muted-foreground">View sponsors organized by event. Changed sponsors are flagged.</p>
        </div>
        <div className="flex items-center gap-1 rounded-lg border bg-muted p-1">
          <Button variant={view === "grouped" ? "default" : "ghost"} size="sm" onClick={() => setView("grouped")} className="gap-1.5">
            <LayoutList className="h-4 w-4" />
            Grouped
          </Button>
          <Button variant={view === "table" ? "default" : "ghost"} size="sm" onClick={() => setView("table")} className="gap-1.5">
            <TableIcon className="h-4 w-4" />
            Table
          </Button>
        </div>
      </div>

      {view === "table" && (
        <>
          <Card>
            <CardContent className="pt-4 pb-4">
              <div className="flex flex-wrap items-center gap-3">
                <Input placeholder="Search sponsor name..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="w-56" />
                <select className="rounded-md border border-input bg-background px-3 py-2 text-sm" value={filterEvent} onChange={(e) => setFilterEvent(e.target.value)}>
                  <option value="all">All Events</option>
                  {sampleEvents.map((evt) => (
                    <option key={evt.id} value={evt.id}>{evt.name}</option>
                  ))}
                </select>
                <select className="rounded-md border border-input bg-background px-3 py-2 text-sm" value={filterTier} onChange={(e) => setFilterTier(e.target.value)}>
                  <option value="all">All Tiers</option>
                  <option value="Gold">Gold</option>
                  <option value="Silver">Silver</option>
                  <option value="Bronze">Bronze</option>
                </select>
                <select className="rounded-md border border-input bg-background px-3 py-2 text-sm" value={filterChanged} onChange={(e) => setFilterChanged(e.target.value)}>
                  <option value="all">All Status</option>
                  <option value="changed">Changed Only</option>
                  <option value="unchanged">Unchanged Only</option>
                </select>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Sponsor</TableHead>
                    <TableHead>Event</TableHead>
                    <TableHead>Tier</TableHead>
                    <TableHead>Website</TableHead>
                    <TableHead>Last Updated</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredSponsors.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center text-muted-foreground py-8">No sponsors match your filters.</TableCell>
                    </TableRow>
                  ) : (
                    filteredSponsors.map((sp) => {
                      const event = sampleEvents.find((e) => e.id === sp.eventId);
                      return (
                        <TableRow key={sp.id} className={cn(sp.changed && "bg-destructive/5")}>
                          <TableCell className="font-medium">
                            <div className="flex items-center gap-2">
                              <div className="h-8 w-8 rounded bg-muted flex items-center justify-center text-xs font-bold text-muted-foreground">
                                {sp.name.charAt(0)}
                              </div>
                              {sp.name}
                            </div>
                          </TableCell>
                          <TableCell className="text-sm">{event?.name}</TableCell>
                          <TableCell><Badge className={tierColors[sp.tier]} variant="outline">{sp.tier}</Badge></TableCell>
                          <TableCell>
                            <a href={sp.websiteUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline inline-flex items-center gap-1 text-sm">
                              Visit <ExternalLink className="h-3 w-3" />
                            </a>
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">{sp.updatedAt}</TableCell>
                          <TableCell>
                            {sp.changed ? (
                              <Badge variant="destructive" className="text-xs gap-1"><AlertCircle className="h-3 w-3" />Changed</Badge>
                            ) : (
                              <span className="text-xs text-muted-foreground">No changes</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}

      {view === "grouped" && sampleEvents.map((event) => {
        const sponsors = getEventSponsors(event.id);
        const isOpen = openEvents.includes(event.id);
        const changedCount = sponsors.filter((s) => s.changed).length;

        return (
          <Collapsible key={event.id} open={isOpen} onOpenChange={() => toggleEvent(event.id)}>
            <Card>
              <CollapsibleTrigger className="w-full">
                <CardHeader className="flex flex-row items-center justify-between cursor-pointer hover:bg-muted/50 transition-colors rounded-t-lg">
                  <div className="flex items-center gap-3">
                    <CardTitle className="text-lg">{event.name}</CardTitle>
                    <Badge variant="outline" className="text-xs">{event.status}</Badge>
                    {changedCount > 0 && (
                      <Badge variant="destructive" className="text-xs gap-1">
                        <AlertCircle className="h-3 w-3" />{changedCount} changed
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <span className="text-sm">{sponsors.length} sponsors</span>
                    <ChevronDown className={cn("h-4 w-4 transition-transform", isOpen && "rotate-180")} />
                  </div>
                </CardHeader>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <CardContent className="pt-0">
                  {sponsors.length === 0 ? (
                    <p className="text-sm text-muted-foreground py-4">No sponsors tracked yet.</p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Sponsor</TableHead>
                          <TableHead>Tier</TableHead>
                          <TableHead>Website</TableHead>
                          <TableHead>Last Updated</TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {sponsors.map((sp) => (
                          <TableRow key={sp.id} className={cn(sp.changed && "bg-destructive/5")}>
                            <TableCell className="font-medium">
                              <div className="flex items-center gap-2">
                                <div className="h-8 w-8 rounded bg-muted flex items-center justify-center text-xs font-bold text-muted-foreground">
                                  {sp.name.charAt(0)}
                                </div>
                                {sp.name}
                              </div>
                            </TableCell>
                            <TableCell><Badge className={tierColors[sp.tier]} variant="outline">{sp.tier}</Badge></TableCell>
                            <TableCell>
                              <a href={sp.websiteUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline inline-flex items-center gap-1 text-sm">
                                Visit <ExternalLink className="h-3 w-3" />
                              </a>
                            </TableCell>
                            <TableCell className="text-sm text-muted-foreground">{sp.updatedAt}</TableCell>
                            <TableCell>
                              {sp.changed ? (
                                <Badge variant="destructive" className="text-xs gap-1"><AlertCircle className="h-3 w-3" />Changed</Badge>
                              ) : (
                                <span className="text-xs text-muted-foreground">No changes</span>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>
        );
      })}
    </div>
  );
}
