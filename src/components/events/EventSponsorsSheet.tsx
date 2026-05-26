"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  AlertCircle,
  ExternalLink,
  Loader2,
  RefreshCw,
  History,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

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
  status: "Active" | "Upcoming" | "Completed";
  created_at?: string;
  createdAt?: string;
  isFree?: boolean;
}

interface AdminSponsor {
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

interface EventSponsorsSheetProps {
  event: AdminEvent | null;
  onClose: () => void;
  sponsors: AdminSponsor[];
  logs: ScrapeLog[];
  loading: boolean;
  loadingMore?: boolean;
  hasMore?: boolean;
  onLoadMore?: () => void;
  scrapingEventId: string | number | null;
  onScrape: (event: AdminEvent) => Promise<void>;
  getEventField: (evt: AdminEvent, field: string) => string;
}

const tierColors: Record<string, string> = {
  Gold: "bg-yellow-100 text-yellow-800 border-yellow-300",
  Silver: "bg-gray-100 text-gray-600 border-gray-300",
  Bronze: "bg-orange-100 text-orange-800 border-orange-300",
  Platinum: "bg-purple-100 text-purple-800 border-purple-300",
  Diamond: "bg-cyan-100 text-cyan-800 border-cyan-300",
};

export function EventSponsorsSheet({
  event,
  onClose,
  sponsors,
  logs,
  loading,
  loadingMore = false,
  hasMore = false,
  onLoadMore,
  scrapingEventId,
  onScrape,
  getEventField,
}: EventSponsorsSheetProps) {
  const isScraping = scrapingEventId === event?.id;

  // Fire onLoadMore when the user scrolls within ~120px of the bottom of the
  // sheet's scroll container. The sheet itself is the scrolling element
  // (overflow-y-auto), so the handler attaches to it directly.
  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (!onLoadMore || !hasMore || loadingMore || loading) return;
    const el = e.currentTarget;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 120) {
      onLoadMore();
    }
  };

  return (
    <Sheet open={!!event} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        className={cn("sm:max-w-lg overflow-y-auto")}
        onScroll={handleScroll}
      >
        <SheetHeader>
          <SheetTitle>{event?.name} - Sponsors</SheetTitle>
        </SheetHeader>
        <div className="mt-4 space-y-3">
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : sponsors.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-sm text-muted-foreground mb-3">
                No sponsors tracked for this event.
              </p>
              {event && getEventField(event, "sponsorsPortalLink") && (
                <Button
                  size="sm"
                  onClick={() => event && onScrape(event)}
                  disabled={isScraping}
                >
                  {isScraping ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Scraping...
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-4 w-4 mr-2" />
                      Scrape Sponsors
                    </>
                  )}
                </Button>
              )}
            </div>
          ) : (
            <>
              {/* {event && getEventField(event, "sponsorsPortalLink") && (
                <div className="flex justify-end mb-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => event && onScrape(event)}
                    disabled={isScraping}
                  >
                    {isScraping ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Scraping...
                      </>
                    ) : (
                      <>
                        <RefreshCw className="h-4 w-4 mr-2" />
                        Re-scrape
                      </>
                    )}
                  </Button>
                </div>
              )} */}
             {sponsors.map((sp) => (
  <div
    key={sp.id}
    className={cn(
      "flex items-center justify-between gap-3 rounded-lg border p-3",
      sp.changed && "border-destructive/40 bg-destructive/5"
    )}
  >
    {/* Left Section */}
    <div className="flex items-center gap-3 min-w-0 flex-1">
      <div className="h-10 w-10 rounded-md bg-muted flex items-center justify-center text-sm font-bold text-muted-foreground shrink-0">
        {sp.name.charAt(0)}
      </div>

      <div className="flex-1 min-w-0">
        {/* Sponsor Name */}
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="font-medium text-sm truncate block max-w-[220px] cursor-default">
                {sp.name}
              </span>
            </TooltipTrigger>

            {sp.name.length > 25 && (
              <TooltipContent>
                <p>{sp.name}</p>
              </TooltipContent>
            )}
          </Tooltip>
        </TooltipProvider>

        {/* Bottom Row */}
        <div className="flex items-center gap-3 mt-1">
          {sp.website_url && (
            <a
              href={sp.website_url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary hover:underline inline-flex items-center gap-1 text-xs truncate max-w-[220px]"
            >
              {sp.website_url.replace(/^https?:\/\//, "")}
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
          )}

          <span className="text-xs text-muted-foreground whitespace-nowrap">
            Updated{" "}
            {sp.updated_at
              ? new Date(sp.updated_at).toLocaleDateString()
              : "N/A"}
          </span>
        </div>
      </div>
    </div>

    {/* Right Section */}
    <div className="flex items-center gap-2 shrink-0">
      {sp.tier && (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge
                className={cn(
                  "text-xs max-w-[100px] truncate inline-block cursor-default",
                  tierColors[sp.tier] ||
                    "bg-gray-100 text-gray-600 border-gray-300"
                )}
                variant="outline"
              >
                {sp.tier}
              </Badge>
            </TooltipTrigger>
            {sp.tier.length > 10 && (
              <TooltipContent>
                <p>{sp.tier}</p>
              </TooltipContent>
            )}
          </Tooltip>
        </TooltipProvider>
      )}

      {sp.changed && (
        <Badge variant="destructive" className="text-xs gap-1">
          <AlertCircle className="h-3 w-3" />
          Changed
        </Badge>
      )}
    </div>
  </div>
))}

              {(loadingMore || hasMore) && (
                <div className="flex items-center justify-center py-3 text-xs text-muted-foreground">
                  {loadingMore ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Loading more sponsors...
                    </>
                  ) : (
                    "Scroll to load more"
                  )}
                </div>
              )}

              {!hasMore && !loadingMore && sponsors.length > 0 && (
                <div className="flex items-center justify-center py-3 text-xs text-muted-foreground/70">
                  No more sponsors
                </div>
              )}

              {/* Scrape History */}
              {/* {logs.length > 0 && (
                <div className="mt-6 pt-4 border-t">
                  <div className="flex items-center gap-2 mb-3">
                    <History className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm font-medium">Scrape History</span>
                  </div>
                  <div className="space-y-2">
                    {logs.map((log) => (
                      <div
                        key={log.id}
                        className="flex items-start gap-2 text-xs"
                      >
                        <div
                          className={cn(
                            "mt-1 h-2 w-2 rounded-full flex-shrink-0",
                            log.changes_detected
                              ? "bg-destructive"
                              : "bg-muted-foreground/30"
                          )}
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-muted-foreground">{log.summary}</p>
                          <div className="flex items-center gap-2 mt-0.5">
                            <span className="text-muted-foreground/70">
                              {new Date(log.scraped_at).toLocaleString()}
                            </span>
                            {log.sponsors_found != null && (
                              <span className="text-muted-foreground/70">
                                {log.sponsors_found} found
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )} */}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
