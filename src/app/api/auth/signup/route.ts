import { NextRequest, NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import axios from "axios";

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export async function POST(request: NextRequest) {
  try {
    const kamanToken = process.env.KAMAN_API_KEY;
    const inviteUrl = process.env.INVITE_USER_URL || "https://kaman.ai/api/auth/auth/invite-user";
    const kaman: any = getKamanClient(kamanToken);
    const SUBSCRIBER_ROLE_ID = process.env.SUBSCRIBER_ID || "338"; // Ensure this matches the actual subscriber role ID in Kaman
    const body = await request.json();
    const email = (await isValidEmail(body.email || "")) ? body.email : null;
    const username = body.username;

    if (!email || !username) {
      return NextResponse.json(
        { error: "Email and username are required" },
        { status: 400 },
      );
    }

    if (!kamanToken) {
      return NextResponse.json(
        { error: "Authorization token not configured" },
        { status: 500 },
      );
    }

    const signupPayload = {
      email,
      username: username,
      roles: [SUBSCRIBER_ROLE_ID],
    };
console.log(signupPayload,"==================sign payload.");

    const signupResponse = await axios.post(
      inviteUrl,
      signupPayload,
      {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${kaman.token}`,
        },
      },
    );
console.log("Sign up response",signupResponse);

    // Step 3: Store user in local KDL database (optional, for local tracking)
    return NextResponse.json(
      {
        message:
          "Invitation sent successfully. Please check your email to accept the invitation and set your password.",
        signupResponse: signupResponse.data, // ✅ FIX HERE
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("[Signup] Error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
