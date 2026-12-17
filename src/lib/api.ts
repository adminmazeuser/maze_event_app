import { fetchWithAuth } from "./utils";
import { eventsApiUrl } from "./eventsApi";

type FetchEventsParams = {
  role?: string;
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
};

export async function fetchEventsApiforSubscribe(
  params: FetchEventsParams = {}
) {
  try {
    const {
      role ,
      page ,
      limit ,
      search,
      status,
    } = params;

    // Create query params
   const queryParams = new URLSearchParams(
    Object.entries(params).reduce(
      (acc, [key, value]) => {
        if (
          value !== undefined &&
          value !== null &&
          value !== ""
        ) {
          acc[key] = String(value);
        }

        return acc;
      },
      {} as Record<string, string>
    )
  );

    // Optional params
    if (search) {
      queryParams.append("search", search);
    }

    if (status) {
      queryParams.append("status", status);
    }

    // Final URL
    // Admin events list (used by the Refresh Logs page, admins only)
    const url = eventsApiUrl("admin", queryParams);

    console.log("API URL:", url);

    const response = await fetchWithAuth(url);

    if (!response.ok) {
      throw new Error("Failed to fetch events");
    }

    return await response.json();
  } catch (error) {
    console.error("fetchEventsApi Error:", error);
    throw error;
  }
}