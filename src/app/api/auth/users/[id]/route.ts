import { NextRequest, NextResponse } from "next/server";
import { getToken, invalidateKamanUserCache } from "@/lib/auth";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    const { id } = await params;
    const body = await request.json();

    const baseUrl = process.env.KAMAN_API_URL || "https://app32.kaman.ai";
    const url = `${baseUrl}/api/auth/auth/users/${encodeURIComponent(id)}`;

    const res = await fetch(url, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => null);

    if (!res.ok) {
      return NextResponse.json(
        { error: "Failed to update user", details: data },
        { status: res.status },
      );
    }

    invalidateKamanUserCache(token);
    return NextResponse.json(data, { status: 200 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[User Update] Error:", message);
    return NextResponse.json(
      { error: "Failed to update user" },
      { status: 500 },
    );
  }
}
