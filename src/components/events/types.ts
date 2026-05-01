export interface SubscribeEvent {
  id: string | number;
  name: string;
  description?: string;
  start_date?: string;
  end_date?: string;
  location: string;
  status: "Active" | "Upcoming" | "Completed" | string;
  isSubscribe?: boolean;
  user_id?: number | string | null;
  subscribed_at?: string;
  sponsors_portal_link?: string;
}

export type ViewMode = "list" | "grid";
