import axios from "axios";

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

function transformUserToSubscriber(user: KamanUser): Subscriber {
  // Determine plan based on role
  let plan: "Free" | "Pro" | "Enterprise" = "Free";
  if (user.roles?.some((r) => r.name.toLowerCase().includes("admin"))) {
    plan = "Enterprise";
  } else if (user.roles?.some((r) => r.name.toLowerCase().includes("subscriber"))) {
    plan = "Pro";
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
    eventsAccess: 2, // Default value, can be adjusted based on plan or other data
    joined: joinedDate,
    status,
    roles: user.roles,
  };
}

export async function fetchUsers(token: string): Promise<Subscriber[]> {
  try {
    const response = await axios.get(
      "https://kaman.in/api/auth/auth/users",
      {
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
    return users.map(transformUserToSubscriber);
  } catch (error) {
    console.error("Error fetching users:", error);
    throw new Error("Failed to fetch users");
  }
}

export async function searchUsers(token: string, query: string): Promise<Subscriber[]> {
  try {
    const response = await axios.get(
      "https://kaman.in/api/auth/auth/users",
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
    return users.map(transformUserToSubscriber);
  } catch (error) {
    console.error("Error searching users:", error);
    throw new Error("Failed to search users");
  }
}
