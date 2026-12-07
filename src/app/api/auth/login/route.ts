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
    // Step 1: If no clientId provided, verify email to get organizations
    // if (!clientId) {
    //   try {
    //     const verifyResult = await kaman.users.verifyEmail(email);
    //       console.log("================verifyResult   ==================",verifyResult);
    //     if (!verifyResult.exists) {
    //       return NextResponse.json(
    //         { error: "User not found" },
    //         { status: 401 },
    //       );
    //     }

    //     if (
    //       verifyResult.organizations &&
    //       verifyResult.organizations.length > 0
    //     ) {
    //       const mazeOrganization = verifyResult.organizations.find(
    //         (org: any) => org.name === organizationName,
    //       );
    //       console.log("==============mazeOrganization", mazeOrganization);

    //       if (!mazeOrganization) {
    //         return NextResponse.json(
    //           { error: "Maze Event organization not found" },
    //           { status: 400 },
    //         );
    //       }

    //       // If only one org, try to sign in directly
    //       let signInResult;
    //       try {
    //         signInResult = await kaman.users.signIn({
    //           email,
    //           password,
    //           clientId: mazeOrganization.id,
    //         });
    //       } catch (signInError) {
    //         console.error("Sign in error:", signInError);
    //         const { message, status } = extractKamanError(signInError);
    //         return NextResponse.json({ error: message }, { status });
    //       }

    //       const token = getAccessToken(signInResult);

    //       const user: User = {
    //         id: String(signInResult.user.id),
    //         email: signInResult.user.email,
    //         name:
    //           signInResult.user.name ||
    //           signInResult.user.firstName ||
    //           signInResult.user.email.split("@")[0],
    //         roles: signInResult.user.roles || [],
    //         companyId: String(
    //           signInResult.organization?.id || verifyResult.organizations[0].id,
    //         ),
    //         companyName:
    //           signInResult.organization?.name ||
    //           verifyResult.organizations[0].name,
    //       };

    //       const response = NextResponse.json({
    //         user,
    //         message: "Login successful",
    //       });
    //       setAuthCookies(response, token, user);
    //       return response;
    //     }
    //   } catch (error) {
    //     console.error("Verify email error:", error);
    //     const { message, status } = extractKamanError(error);
    //     return NextResponse.json({ error: message }, { status });
    //   }
    // }

    // Step 2: Sign in with clientId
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
      setAuthCookies(response, token, user);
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
