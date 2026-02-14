import { NextRequest, NextResponse } from "next/server";
import { getKamanClient, isMockMode } from "@/lib/kaman";
import { setAuthCookies } from "@/lib/auth";
import { getAccessToken } from "@yoctotta/kaman-connector";
import type { User } from "@/types";

export async function POST(request: NextRequest) {
  try {
    const { email, password, clientId } = await request.json();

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
        role: "admin",
        companyId: "mock-company-1",
        companyName: "Demo Shipping Co.",
      };

      await setAuthCookies("mock-token-12345", mockUser);

      return NextResponse.json({
        user: mockUser,
        message: "Login successful (mock mode)",
      });
    }

    // Real Kaman authentication using connector
    const kaman = getKamanClient();

    // Step 1: If no clientId provided, verify email to get organizations
    if (!clientId) {
      try {
        const verifyResult = await kaman.users.verifyEmail(email);

        if (!verifyResult.exists) {
          return NextResponse.json(
            { error: "User not found" },
            { status: 401 },
          );
        }

        if (
          verifyResult.organizations &&
          verifyResult.organizations.length > 0
        ) {
          // If only one org, try to sign in directly
          if (verifyResult.organizations.length === 1) {
            const signInResult = await kaman.users.signIn({
              email,
              password,
              clientId: verifyResult.organizations[0].id,
            });
            console.log("================signInResult   ==================");
            console.log(signInResult);

            console.log("================signInResult==================");

            const token = getAccessToken(signInResult);
            console.log("================token   ==================");
            console.log(token);

            console.log("================token==================");

            const user: User = {
              id: String(signInResult.user.id),
              email: signInResult.user.email,
              name:
                signInResult.user.name ||
                signInResult.user.firstName ||
                signInResult.user.email.split("@")[0],
              role: "viewer",
              companyId: String(
                signInResult.organization?.id ||
                  verifyResult.organizations[0].id,
              ),
              companyName:
                signInResult.organization?.name ||
                verifyResult.organizations[0].name,
            };

            await setAuthCookies(token, user);

            return NextResponse.json({
              user,
              message: "Login successful",
            });
          }

          // Multiple orgs - return them for user to choose
          return NextResponse.json({
            needsOrganization: true,
            organizations: verifyResult.organizations,
            message: "Please select an organization",
          });
        }
      } catch (error) {
        console.error("Verify email error:", error);
        return NextResponse.json(
          { error: "Authentication failed" },
          { status: 401 },
        );
      }
    }

    // Step 2: Sign in with clientId
    try {
      const signInResult = await kaman.users.signIn({
        email,
        password,
        clientId: Number(clientId),
      });

      const token = getAccessToken(signInResult);
      const user: User = {
        id: String(signInResult.user.id),
        email: signInResult.user.email,
        name:
          signInResult.user.name ||
          signInResult.user.firstName ||
          signInResult.user.email.split("@")[0],
        role: "viewer",
        companyId: String(signInResult.organization?.id || clientId),
        companyName: signInResult.organization?.name || "Organization",
      };

      await setAuthCookies(token, user);

      return NextResponse.json({
        user,
        message: "Login successful",
      });
    } catch (error) {
      console.error("Sign in error:", error);
      return NextResponse.json(
        { error: "Invalid credentials" },
        { status: 401 },
      );
    }
  } catch (error) {
    console.error("Login error:", error);
    return NextResponse.json(
      { error: "Authentication failed" },
      { status: 500 },
    );
  }
}
