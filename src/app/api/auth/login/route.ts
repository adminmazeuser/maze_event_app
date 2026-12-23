
import { NextRequest, NextResponse } from "next/server";
import { isMockMode } from "@/lib/kaman";
import { setAuthCookies } from "@/lib/auth";

interface UserRole {
  id: string | number;
  name: string;
  clientId: string | number;
  role_resources: unknown[];
}

interface User {
  id: string;
  email: string;
  name: string;
  roles: UserRole[];
  companyId: string;
  companyName: string;
}

interface KamanTokenResponse {
  accessToken: string;
  refreshToken?: string;
  tokenType?: string;
  expiresAt?: string;
}

interface JwtPayload {
  sub?: string | number;
  email?: string;
  displayName?: string;
  username?: string;
  role?: string;
  organizationId?: string | number;
  organizationName?: string;
}

const ROLE_NAME_MAP: Record<string, string> = {
  client_administrator: "Client Administrator",
  client_admin: "Client Administrator",
  admin: "Admin",
  member: "Subscriber",
  subscriber: "Subscriber",
};

function getRoleName(role: string): string {
  return (
    ROLE_NAME_MAP[role] ||
    role
      .split("_")
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ")
  );
}

function decodeJwtPayload(token: string): JwtPayload {
  const parts = token.split(".");

  if (parts.length !== 3 || !parts[1]) {
    throw new Error("Invalid authentication token");
  }

  try {
    return JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8")
    ) as JwtPayload;
  } catch {
    throw new Error("Unable to decode authentication token");
  }
}

function createUser(
  payload: JwtPayload,
  email: string,
  clientId: string,
  organizationName: string
): User {
  const roleKey = payload.role || "";

  const roles: UserRole[] = roleKey
    ? [
        {
          id: roleKey,
          name: getRoleName(roleKey),
          clientId: payload.organizationId || clientId,
          role_resources: [],
        },
      ]
    : [];

  return {
    id: String(payload.sub || ""),
    email: payload.email || email,
    name:
      payload.displayName ||
      payload.username ||
      (payload.email || email).split("@")[0],
    roles,
    companyId: String(payload.organizationId || clientId),
    companyName: payload.organizationName || organizationName,
  };
}

function extractKamanError(error: unknown): {
  message: string;
  status: number;
} {
  const err = error as {
    status?: number;
    body?: unknown;
    message?: string;
  };

  const status =
    typeof err?.status === "number" ? err.status : 401;

  let message: string | undefined;

  if (typeof err?.body === "string") {
    message = err.body;
  } else if (err?.body && typeof err.body === "object") {
    const body = err.body as {
      error?: string;
      message?: string;
    };

    message = body.error || body.message;
  }

  return {
    message: message || err?.message || "Authentication failed",
    status,
  };
}

async function authenticateWithKaman(
  email: string,
  password: string,
  apiKey?: string
): Promise<KamanTokenResponse> {
  const rawBaseUrl = process.env.KAMAN_API_URL;

  const baseUrl =
    rawBaseUrl && /^https?:\/\//i.test(rawBaseUrl)
      ? rawBaseUrl.replace(/\/+$/, "")
      : "https://app.camaan.ai";

  const response = await fetch(
    `${baseUrl}/api/v1/auth/token`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey
          ? { Authorization: `Bearer ${apiKey}` }
          : {}),
      },
      body: JSON.stringify({ email, password }),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    }
  );

  const text = await response.text();

  let data: unknown;

  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = text;
  }

  if (!response.ok) {
    throw {
      status: response.status,
      body: data,
      message: response.statusText,
    };
  }

  if (
    !data ||
    typeof data !== "object" ||
    typeof (data as KamanTokenResponse).accessToken !== "string"
  ) {
    throw {
      status: 502,
      message: "Invalid authentication response from Kaman",
    };
  }

  return data as KamanTokenResponse;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const { email, password, clientId } = body;

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password
    ) {
      return NextResponse.json(
        { error: "Email and password are required" },
        { status: 400 }
      );
    }

    // Mock authentication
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
            role_resources: [],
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

    // Kaman authentication
    const tokenData = await authenticateWithKaman(
      email.trim(),
      password,
      process.env.KAMAN_API_KEY
    );

    const payload = decodeJwtPayload(tokenData.accessToken);

    if (!payload.sub) {
      throw {
        status: 502,
        message: "User ID missing from authentication token",
      };
    }

    const user = createUser(
      payload,
      email,
      String(clientId || ""),
      process.env.ORGANIZATION_NAME || "The Maze"
    );

    const response = NextResponse.json({
      user,
      message: "Login successful",
    });

    setAuthCookies(
      response,
      tokenData.accessToken,
      user,
      tokenData.refreshToken
    );

    return response;

  } catch (error) {
    console.error("Login error:", error);

    const { message, status } = extractKamanError(error);

    return NextResponse.json(
      { error: message },
      { status }
    );
  }
}
