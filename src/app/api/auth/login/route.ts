import { NextRequest, NextResponse } from "next/server";
import { getKamanClient, isMockMode } from "@/lib/kaman";
import { setAuthCookies } from "@/lib/auth";


interface User {
  id: string;
  email: string;
  name: string;
  roles: any[];   // 👈 changed to any
  companyId: string;
  companyName: string;
}

function extractKamanError(error: unknown): { message: string; status: number } {
  const err = error as { status?: number; body?: unknown; message?: string };
  const status = typeof err?.status === "number" ? err.status : 401;
  const body = err?.body;
  let message: string | undefined;
  if (body && typeof body === "object") {
    const b = body as { error?: string; message?: string };
    message = b.error || b.message;
  } else if (typeof body === "string") {
    message = body;
  }
  if (!message) message = err?.message || "Authentication failed";
  return { message, status };
}
export async function POST(request: NextRequest) {

  try {
    const { email, password, clientId } = await request.json();

    console.log(email, password, clientId, "==================login payload.");

    const kamanToken = process.env.KAMAN_API_KEY;
    const organizationName = process.env.ORGANIZATION_NAME || "Maze_event";
    if (!email || !password) {
      return NextResponse.json(
        { error: "Email and password are required" },
        { status: 400 },
      );
    }

    // Mock mode for demo
    if (isMockMode()) {
      const mockUser: User = {
        id: "mock-user-1",
        email,
        name: "Demo Captain",
        roles: [
          {
            id: 1,
            name: "admin",
            clientId: 1,
          },
        ],
        companyId: "mock-company-1",
        companyName: "Demo Shipping Co.",
      };

      const response = NextResponse.json({
        user: mockUser,
        message: "Login successful (mock mode)",
      });
      setAuthCookies(response, "mock-token-12345", mockUser);
      return response;
    }

    // Real Kaman authentication using connector
    const kaman = getKamanClient(kamanToken);
    console.log(kaman, "==================kaman client.");
    try {
      const rawBaseUrl = process.env.KAMAN_API_URL;
      const baseUrl = (
        rawBaseUrl && /^https?:\/\//i.test(rawBaseUrl)
          ? rawBaseUrl
          : "https://app32.kaman.ai"
      ).replace(/\/$/, "");
      const loginUrl = `${baseUrl}/api/v1/auth/token`;

      const loginRes: any = await fetch(loginUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          // ...(kamanToken ? { Authorization: `Bearer ${kamanToken}` } : {}),
        },
        body: JSON.stringify({ email, password }),
      });
      const text = await loginRes.text();
      let data: any;
      try {
        data = text ? JSON.parse(text) : undefined;
      } catch {
        data = text;
      }

      if (!loginRes.ok) {
        throw { status: loginRes.status, body: data, message: loginRes.statusText };
      }

      console.log("accessToken =================>", data?.accessToken);

      // /api/v1/auth/token returns { accessToken, refreshToken, tokenType, expiresAt }
      // with no user object, so user details come from the JWT payload.
      const token: string = data?.accessToken;
      if (!token) {
        throw { status: 401, body: data, message: "No access token returned" };
      }
      const payload = JSON.parse(
        Buffer.from(token.split(".")[1], "base64url").toString("utf8"),
      );
      console.log("=================payload=====================");
      console.log(payload)
      console.log("=================payload=====================");
      // Map the token's role key to the role name the old API returned.
      const ROLE_NAME_MAP: Record<string, string> = {
        client_administrator: "Client Administrator",
        client_admin: "Client Administrator",
        admin: "Admin",
        member: "Subscriber",
        subscriber: "Subscriber",
      };
      const roleKey: string = payload.role || "";
      const roleName =
        ROLE_NAME_MAP[roleKey] ||
        roleKey
          .split("_")
          .map((w: string) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(" ");

      // Same structure as the old /api/auth/auth/login response.
      // The token has no numeric role id or role_resources, so the role key
      // is used as the id and role_resources is empty.
      const userRole = roleKey
        ? [
            {
              id: roleKey,
              name: roleName,
              clientId: payload.organizationId || clientId,
              role_resources: [],
            },
          ]
        : [];
      console.log(userRole, "=================userRole=====================");

      const user: User = {
        id: String(payload.sub),
        email: payload.email || email,
        name:
          payload.displayName ||
          payload.username ||
          (payload.email || email).split("@")[0],
        roles: userRole,
        companyId: String(payload.organizationId || clientId),
        companyName: payload.organizationName || organizationName,
      };

      const response = NextResponse.json({
        user,
        message: "Login successful",
      });
      // Keep the refresh token so src/proxy.ts can renew the access token
      setAuthCookies(response, token, user, data?.refreshToken);
      return response;
    } catch (error) {
      console.error("Sign in error:", error);
      const { message, status } = extractKamanError(error);
      return NextResponse.json({ error: message }, { status });
    }
  } catch (error) {
    console.error("Login error:", error);
    return NextResponse.json(
      { error: "Authentication failed" },
      { status: 500 },
    );
  }
}
