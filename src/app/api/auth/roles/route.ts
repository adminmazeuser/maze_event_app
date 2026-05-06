import { NextRequest, NextResponse } from "next/server";
import { fetchRoles } from "@/lib/roles";

export async function GET(request: NextRequest) {
  try {
    const kamanToken = process.env.KAMAN_API_KEY;

    if (!kamanToken) {
      return NextResponse.json(
        { error: "Authorization token not configured" },
        { status: 500 },
      );
    }

    const roles = await fetchRoles(kamanToken);
    return NextResponse.json(roles, { status: 200 });
  } catch (error) {
    console.error("[Roles] Error:", error);
    return NextResponse.json(
      { error: "Failed to fetch roles" },
      { status: 500 },
    );
  }
}
