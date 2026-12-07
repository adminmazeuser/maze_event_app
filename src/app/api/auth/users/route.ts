import axios from "axios";
import {
  NextRequest,
  NextResponse,
} from "next/server";

import { getKamanClient } from "@/lib/kaman";

interface Subscriber {
  id: string | number;
  email: string;
  name: string;
  plan: "Free" | "Pro" | "Enterprise";
  eventsAccess: number;
  joined: string;
  status: "Active" | "Inactive";
  roles?: Array<{
    id: number | string;
    name: string;
    clientId?: number;
  }>;
}

interface KamanUser {
  id: number | string;
  username: string;
  email: string;
  created_at: string;
  invitation_status: string;
  clientId: number | string;
  clientName: string;
  roles: Array<{
    id: number | string;
    name: string;
  }>;
}

// Shape returned by /api/v1/admin/users
interface AdminApiUser {
  id: string;
  email: string;
  username: string;
  displayName?: string;
  role: string;
  status: string;
  organizationId: string;
  createdAt: string;
  updatedAt?: string;
}

// The new API uses role keys; map them to the role names the UI expects.
const ROLE_NAME_MAP: Record<string, string> = {
  client_administrator: "Client Administrator",
  client_admin: "Client Administrator",
  admin: "Admin",
  member: "Subscriber",
  subscriber: "Subscriber",
};

// Convert a /api/v1/admin/users record into the old /api/auth/auth/users shape.
function toLegacyUser(user: AdminApiUser): KamanUser {
  const roleName =
    ROLE_NAME_MAP[user.role] ||
    user.role
      .split("_")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");

  return {
    id: user.id,
    username: user.displayName || user.username,
    email: user.email,
    created_at: user.createdAt,
    invitation_status: user.status,
    clientId: user.organizationId,
    clientName: process.env.ORGANIZATION_NAME || "Maze Events",
    roles: [{ id: user.role, name: roleName }],
  };
}

export async function GET(
  request: NextRequest
) {
  try {
    // =====================================================
    // TOKEN
    // =====================================================
    const kamanToken =
      process.env.KAMAN_API_KEY;

    if (!kamanToken) {
      return NextResponse.json(
        {
          error:
            "Authorization token not configured",
        },
        { status: 500 }
      );
    }

    // =====================================================
    // SEARCH PARAM
    // =====================================================
    const searchQuery =
      request.nextUrl.searchParams.get(
        "search"
      ) || undefined;

    // =====================================================
    // FETCH USERS FROM API
    // =====================================================
    const response = await axios.get(
      "https://app32.kaman.ai/api/v1/admin/users",
      {
        params: searchQuery
          ? {
              search:
                searchQuery,
            }
          : {},
        headers: {
          Authorization: `Bearer ${kamanToken}`,
          "Content-Type":
            "application/json",
        },
      }
    );

    // =====================================================
    // HANDLE RESPONSE FORMAT
    // =====================================================
    const data: any =
      response.data;

    let users: KamanUser[] =
      [];

    if (Array.isArray(data)) {
      users = data.map(toLegacyUser);
    } else if (
      Array.isArray(data?.data)
    ) {
      users = data.data;
    } else if (
      Array.isArray(data?.users)
    ) {
      users = data.users;
    }

    // =====================================================
    // FILTER USERS
    // =====================================================
    const filteredUsers =
      users.filter((user) => {
        const roleNames =
          user.roles?.map((r) =>
            r.name.toLowerCase()
          ) || [];

        const isSubscriber =
          roleNames.some(
            (role) =>
              role.includes(
                "subscriber"
              )
          );

        const isClientAdmin =
          roleNames.some(
            (role) =>
              role.includes(
                "client administrator"
              )
          );

        return (
          isSubscriber &&
          !isClientAdmin
        );
      });

    // =====================================================
    // USER IDS
    // =====================================================
    const userIds =
      filteredUsers.map(
        (user) => user.id
      );

    // =====================================================
    // KAMAN CLIENT
    // =====================================================
    const kaman =
      getKamanClient(
        kamanToken
      );

    // =====================================================
    // FETCH EVENT COUNTS
    // =====================================================
    const eventCountMap =
      new Map<string, number>();

    try {
      if (userIds.length > 0) {
     const result =
  await kaman.kdl.executeSQL(`
      SELECT 
        user_id,
        COUNT(*) as count
      FROM main.user_events
      WHERE user_id IN (${userIds
        .map((id) => `'${String(id).replace(/'/g, "''")}'`)
        .join(",")})
      GROUP BY user_id
    `,"mazeevents");

        const rows =
          result.data || [];

        rows.forEach(
          (row: any) => {
            eventCountMap.set(
              String(
                row.user_id
              ),
              Number(
                row.count
              )
            );
          }
        );
      }
    } catch (error) {
      console.warn(
        "Failed to fetch event counts",
        error
      );
    }

    // =====================================================
    // TRANSFORM RESPONSE
    // =====================================================
    const subscribers: Subscriber[] =
      filteredUsers.map(
        (user) => ({
          id: user.id,
          email: user.email,
          name: user.username,

          // Keep same structure
          plan: "Free",

          eventsAccess:
            eventCountMap.get(
              String(user.id)
            ) || 0,

          joined: new Date(
            user.created_at
          )
            .toISOString()
            .split("T")[0],

          status:
            user.invitation_status ===
            "active"
              ? "Active"
              : "Inactive",

          roles: user.roles,
        })
      );

    // =====================================================
    // RESPONSE
    // =====================================================
    return NextResponse.json(
      subscribers,
      { status: 200 }
    );
  } catch (error) {
    console.error(
      "[Users API Error]:",
      error
    );

    return NextResponse.json(
      {
        error:
          "Failed to fetch users",
      },
      { status: 500 }
    );
  }
}