import { NextRequest, NextResponse } from "next/server";
import { fetchUsers, searchUsers } from "@/lib/services/users";

export async function GET(request: NextRequest) {
  try {
    const kamanToken = process.env.KAMAN_API_KEY;
    const searchQuery = request.nextUrl.searchParams.get("search");

    if (!kamanToken) {
      return NextResponse.json(
        { error: "Authorization token not configured" },
        { status: 500 }
      );
    }

    let users;
    if (searchQuery) {
      users = await searchUsers(kamanToken, searchQuery);
    } else {
      users = await fetchUsers(kamanToken);
    }

    return NextResponse.json(users, { status: 200 });
  } catch (error) {
    console.error("[Users] Error:", error);
    return NextResponse.json(
      { error: "Failed to fetch users" },
      { status: 500 }
    );
  }
}
