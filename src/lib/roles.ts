import axios from "axios";

export interface Role {
  id: number;
  name: string;
  clientId: number;
  description: string | null;
  resources: Array<{
    id: number;
    resource: string;
    permission_level: number;
  }>;
}

export async function fetchRoles(token: string): Promise<Role[]> {
  try {
    const response = await axios.get(
      "https://kaman.in/api/auth/auth/organizations/17/roles",
      {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      }
    );
    return response.data;
  } catch (error) {
    console.error("Error fetching roles:", error);
    throw new Error("Failed to fetch roles");
  }
}
