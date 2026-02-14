export interface Event {
  id: string;
  name: string;
  description: string;
  startDate: string;
  endDate: string;
  location: string;
  sponsorsPortalLink: string;
  status: "Active" | "Upcoming" | "Completed";
  createdAt: string;
}

export interface Sponsor {
  id: string;
  eventId: string;
  name: string;
  logoUrl: string;
  tier: "Gold" | "Silver" | "Bronze";
  websiteUrl: string;
  changed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ScrapeLog {
  id: string;
  eventId: string;
  scrapedAt: string;
  changesDetected: boolean;
  summary: string;
}

export const sampleEvents: Event[] = [
  {
    id: "evt-1",
    name: "TechConnect Summit 2026",
    description: "Annual technology conference bringing together industry leaders and innovators.",
    startDate: "2026-03-15",
    endDate: "2026-03-18",
    location: "San Francisco, CA",
    sponsorsPortalLink: "https://techconnect2026.com/sponsors",
    status: "Active",
    createdAt: "2025-11-01",
  },
  {
    id: "evt-2",
    name: "Global Marketing Expo",
    description: "Premier marketing event showcasing the latest trends in digital marketing.",
    startDate: "2026-05-10",
    endDate: "2026-05-12",
    location: "New York, NY",
    sponsorsPortalLink: "https://globalmarketingexpo.com/partners",
    status: "Upcoming",
    createdAt: "2025-12-15",
  },
  {
    id: "evt-3",
    name: "AI & Data Science Forum",
    description: "Deep dive into artificial intelligence and data science applications.",
    startDate: "2026-07-20",
    endDate: "2026-07-22",
    location: "Austin, TX",
    sponsorsPortalLink: "https://aidsforum2026.com/sponsors",
    status: "Upcoming",
    createdAt: "2026-01-10",
  },
  {
    id: "evt-4",
    name: "FinTech World 2025",
    description: "Financial technology conference that wrapped up with record attendance.",
    startDate: "2025-09-05",
    endDate: "2025-09-07",
    location: "London, UK",
    sponsorsPortalLink: "https://fintechworld2025.com/sponsors",
    status: "Completed",
    createdAt: "2025-05-20",
  },
];

export const sampleSponsors: Sponsor[] = [
  // TechConnect Summit
  { id: "sp-1", eventId: "evt-1", name: "CloudVerse Inc.", logoUrl: "", tier: "Gold", websiteUrl: "https://cloudverse.io", changed: true, createdAt: "2025-11-15", updatedAt: "2026-02-12" },
  { id: "sp-2", eventId: "evt-1", name: "DataStream Pro", logoUrl: "", tier: "Gold", websiteUrl: "https://datastreamspro.com", changed: false, createdAt: "2025-11-20", updatedAt: "2026-02-10" },
  { id: "sp-3", eventId: "evt-1", name: "NeuralWorks", logoUrl: "", tier: "Silver", websiteUrl: "https://neuralworks.ai", changed: true, createdAt: "2025-12-01", updatedAt: "2026-02-12" },
  { id: "sp-4", eventId: "evt-1", name: "ByteForge Labs", logoUrl: "", tier: "Silver", websiteUrl: "https://byteforge.dev", changed: false, createdAt: "2025-12-05", updatedAt: "2026-02-08" },
  { id: "sp-5", eventId: "evt-1", name: "PixelCraft Studio", logoUrl: "", tier: "Bronze", websiteUrl: "https://pixelcraft.studio", changed: false, createdAt: "2025-12-10", updatedAt: "2026-02-06" },

  // Global Marketing Expo
  { id: "sp-6", eventId: "evt-2", name: "AdVantage Media", logoUrl: "", tier: "Gold", websiteUrl: "https://advantagemedia.com", changed: false, createdAt: "2026-01-05", updatedAt: "2026-02-10" },
  { id: "sp-7", eventId: "evt-2", name: "EngagePro", logoUrl: "", tier: "Silver", websiteUrl: "https://engagepro.com", changed: true, createdAt: "2026-01-10", updatedAt: "2026-02-12" },
  { id: "sp-8", eventId: "evt-2", name: "BrandLift Co.", logoUrl: "", tier: "Bronze", websiteUrl: "https://brandlift.co", changed: false, createdAt: "2026-01-15", updatedAt: "2026-02-08" },

  // AI & Data Science Forum
  { id: "sp-9", eventId: "evt-3", name: "DeepMind Analytics", logoUrl: "", tier: "Gold", websiteUrl: "https://deepmindanalytics.ai", changed: false, createdAt: "2026-01-20", updatedAt: "2026-02-10" },
  { id: "sp-10", eventId: "evt-3", name: "TensorFlow Labs", logoUrl: "", tier: "Silver", websiteUrl: "https://tensorflowlabs.com", changed: false, createdAt: "2026-01-25", updatedAt: "2026-02-08" },

  // FinTech World
  { id: "sp-11", eventId: "evt-4", name: "PayStream Global", logoUrl: "", tier: "Gold", websiteUrl: "https://paystreamglobal.com", changed: false, createdAt: "2025-06-01", updatedAt: "2025-09-07" },
  { id: "sp-12", eventId: "evt-4", name: "CryptoVault", logoUrl: "", tier: "Silver", websiteUrl: "https://cryptovault.io", changed: false, createdAt: "2025-06-10", updatedAt: "2025-09-07" },
  { id: "sp-13", eventId: "evt-4", name: "LedgerTech", logoUrl: "", tier: "Bronze", websiteUrl: "https://ledgertech.com", changed: false, createdAt: "2025-06-15", updatedAt: "2025-09-07" },
];

export const sampleScrapeLogs: ScrapeLog[] = [
  { id: "log-1", eventId: "evt-1", scrapedAt: "2026-02-12T14:30:00Z", changesDetected: true, summary: "CloudVerse Inc. tier updated from Silver to Gold. NeuralWorks website URL changed." },
  { id: "log-2", eventId: "evt-1", scrapedAt: "2026-02-12T08:30:00Z", changesDetected: false, summary: "No changes detected." },
  { id: "log-3", eventId: "evt-2", scrapedAt: "2026-02-12T14:30:00Z", changesDetected: true, summary: "EngagePro logo URL updated." },
  { id: "log-4", eventId: "evt-2", scrapedAt: "2026-02-12T08:30:00Z", changesDetected: false, summary: "No changes detected." },
  { id: "log-5", eventId: "evt-3", scrapedAt: "2026-02-10T14:30:00Z", changesDetected: false, summary: "No changes detected." },
];

export function getEventSponsors(eventId: string): Sponsor[] {
  return sampleSponsors.filter((s) => s.eventId === eventId);
}

export function getEventScrapeLogs(eventId: string): ScrapeLog[] {
  return sampleScrapeLogs.filter((l) => l.eventId === eventId);
}

export function getEventById(eventId: string): Event | undefined {
  return sampleEvents.find((e) => e.id === eventId);
}
