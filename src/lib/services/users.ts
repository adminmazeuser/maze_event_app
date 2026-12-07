import axios from "axios";
import { getKamanClient } from "@/lib/kaman";
import { getToken } from "@/lib/auth";

export interface Subscriber {
  id: string | number;
  email: string;
  name: string;
  plan: "Free" | "Pro" | "Enterprise";
  eventsAccess: number;
  joined: string;
  status: "Active" | "Inactive";
  roles?: Array<{
    id: number;
    name: string;
    clientId?: number;
  }>;
}

interface KamanUser {
  id: number;
  username: string;
  email: string;
  created_at: string;
  invitation_status: string;
  clientId: number;
  clientName: string;
  roles: Array<{
    id: number;
    name: string;
  }>;
}

interface KamanUsersResponse {
  total: number;
  limit: number;
  skip: number;
  data: KamanUser[];
}

async function transformUserToSubscriber(user: KamanUser): Promise<Subscriber> {
  console.log("===============users===================")
  console.log(user)
  console.log("===============users===================")
const token:any = await getToken();
  // Determine plan based on role
  let plan: "Free" | "Pro" | "Enterprise" = "Free";
  const isAdmin = user.roles?.some((r) => r.name.toLowerCase().includes("admin") || r.name.toLowerCase().includes("client_administrator"));
  const isSubscriber = user.roles?.some((r) => r.name.toLowerCase().includes("subscriber"));
  
  if (isAdmin) {
    plan = "Free";
  } else if (isSubscriber) {
    plan = "Free";
  }

  // Calculate eventsAccess based on role
  let eventsAccess:any = 0;
  try {
    const kaman = getKamanClient(token);
    if (isSubscriber) {
      // For subscribers, count events they are subscribed to
      const result = await kaman.kdl.query({
        lakeName: "mazeevents",
        schemaName: "main",
        tableName: "user_events",
        columns: ["COUNT(*) as count"],
        where: `user_id = ${user.id}`,
      });
      eventsAccess = Number((result.data?.[0] as any)?.count) || 0;
    } else {
      // For admins, get total events count
      const result = await kaman.kdl.query({
        lakeName: "mazeevents",
        schemaName: "main",
        tableName: "events",
        columns: ["COUNT(*) as count"],
      });
      eventsAccess = Number((result.data?.[0] as any)?.count) || 0;
    }
  } catch (error) {
    console.warn("Failed to fetch events access count for user", user.id, error);
    eventsAccess = 0; // fallback
  }

  // Convert created_at to date format (YYYY-MM-DD)
  const joinedDate = new Date(user.created_at).toISOString().split("T")[0];

  // Map invitation_status to Active/Inactive
  const status: "Active" | "Inactive" =
    user.invitation_status === "active" ? "Active" : "Inactive";

  return {
    id: user.id,
    email: user.email,
    name: user.username,
    plan,
    eventsAccess,
    joined: joinedDate,
    status,
    roles: user.roles,
  };
}

export async function fetchUsers(
  token: string
): Promise<Subscriber[]> {
  try {
    const response = await axios.get(
      "https://app32.kaman.ai/api/auth/auth/users",
      {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      }
    );

    // =====================================================
    // HANDLE DIFFERENT RESPONSE FORMATS
    // =====================================================
    const data: any =
      response.data as
        | KamanUsersResponse
        | KamanUser[]
        | undefined;

    let users: KamanUser[] = [];

    if (Array.isArray(data)) {
      users = data;

    } else if (
      data?.data &&
      Array.isArray(data.data)
    ) {
      users = data.data;

    } else if (
      data?.users &&
      Array.isArray(data.users)
    ) {
      users = data.users;
    }

    // =====================================================
    // FILTER ONLY SUBSCRIBERS
    // EXCLUDE CLIENT ADMINISTRATORS
    // =====================================================
    const filteredUsers = users.filter((user) => {
      const roleNames =
        user.roles?.map((r) =>
          r.name.toLowerCase()
        ) || [];

      // Must contain subscriber role
      const isSubscriber = roleNames.some((role) =>
        role.includes("subscriber")
      );

      // Exclude client administrators
      const isClientAdmin = roleNames.some((role) =>
        role.includes("client_administrator")
      );

      return isSubscriber && !isClientAdmin;
    });

    console.log(
      `[fetchUsers] Total=${users.length} | Subscribers=${filteredUsers.length}`
    );

    // =====================================================
    // TRANSFORM USERS
    // =====================================================
    return Promise.all(
      filteredUsers.map(transformUserToSubscriber)
    );

  } catch (error) {
    console.error(
      "Error fetching users:",
      error
    );

    throw new Error("Failed to fetch users");
  }
}

export async function searchUsers(token: string, query: string): Promise<Subscriber[]> {
  try {
    const response = await axios.get(
      "https://app32.kaman.ai/api/auth/auth/users",
      {
        params: {
          search: query,
        },
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      }
    );

    // Handle different response formats
    const data:any = response.data as KamanUsersResponse | KamanUser[] | undefined;

    let users: KamanUser[] = [];

    if (Array.isArray(data)) {
      users = data;
    } else if (data?.data && Array.isArray(data.data)) {
      users = data.data;
    } else if (data?.users && Array.isArray(data.users)) {
      users = data.users;
    }

    // Transform users to subscribers
    return Promise.all(users.map(transformUserToSubscriber));
  } catch (error) {
    console.error("Error searching users:", error);
    throw new Error("Failed to search users");
  }
}
