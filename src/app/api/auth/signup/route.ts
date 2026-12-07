import { NextRequest, NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import axios from "axios";

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export async function POST(request: NextRequest) {
  try {
    const kamanToken = process.env.KAMAN_API_KEY;
    const inviteUrl = process.env.INVITE_USER_URL || "https://app32.kaman.ai/api/auth/auth/invite-user";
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
        validateStatus: () => true,
      },
    );
    console.log("Sign up response status:", signupResponse.status);
    console.log("Sign up response data:", signupResponse.data);

    if (signupResponse.status >= 400 || signupResponse.data?.success === false) {
      return NextResponse.json(
        {
          message:
            signupResponse.data?.message ||
            signupResponse.data?.error ||
            "Failed to send invitation",
          success: false,
          // signupResponse: signupResponse.data,
        },
        { status: signupResponse.status >= 400 ? signupResponse.status : 400 },
      );
    }

    return NextResponse.json(
      {
        message:
          "Invitation sent successfully. Please check your email to accept the invitation and set your password.",
        success: true,
        signupResponse: signupResponse.data,
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    const axiosError = axios.isAxiosError(error) ? error : null;
    const responseData = axiosError?.response?.data as
      | { message?: string; error?: string }
      | undefined;
    const errorMessage =
      error instanceof Error ? error.message : "Internal server error";

    console.error("[Signup] Error:", responseData || errorMessage);

    return NextResponse.json(
      {
        message:
          responseData?.message ||
          responseData?.error ||
          errorMessage,
        success: false,
        error: responseData,
      },
      { status: axiosError?.response?.status || 500 },
    );
  }
}
