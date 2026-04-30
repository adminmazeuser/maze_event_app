import { NextRequest, NextResponse } from "next/server";
import {
  createTable,
  getLastInsertedRow,
  insertIntoKDL,
  tableExists,
  TABLES,
} from "@/lib/kdl";
import { getKamanClient, isMockMode } from "@/lib/kaman";
import axios from "axios";



function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export async function POST(request: NextRequest) {
  try {
    const kamanToken = process.env.KAMAN_TOKEN;

     const kaman:any = getKamanClient(kamanToken);
    console.log("================signup===========");
  console.log(kaman.token,"==================>KamanConnector");
  // console.log(kaman.KamanConnector.token, "==================>KamanConnector token");
  
    console.log("================signup===========");

    
    const body = await request.json();
    console.log("=========log body",body);
    //  const { email, userName } = await request.json();
    //  console.log("=========log body", userName, email);
    const email = await isValidEmail(body.email || "") ? body.email : null;
    const username = body.username;
    const password = body.password;

     console.log("=========log email", email);
     console.log("=========log username", username);
     console.log("=========log password", password);

    if (!email || !username || !password) {
      return NextResponse.json(
        { error: "Email, username, and password are required" },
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
      username:username,
      password:password,
       "roleIds": [
    17
  ]
    };

  const signupResponse = await axios.post(
    "https://kaman.in/api/auth/auth/users",
    signupPayload,
    {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${kaman.token}`,
      },
    },
  );



    // if (!signupResponse.ok) {
    //   console.error("[Signup] User creation failed:", signupResponse.statusText);
    //   const errorData = await signupResponse.text();
    //   console.error("[Signup] Error details:", errorData);
    //   return NextResponse.json(
    //     { error: "Failed to create user account" },
    //     { status: 500 },
    //   );
    // }

    // const signupData = await signupResponse.json();
    console.log("[Signup] User created successfully:", signupResponse);

    // Step 3: Store user in local KDL database (optional, for local tracking)
    return NextResponse.json(
      {
        message:
          "Invitation sent successfully. Please check your email to accept the invitation and set your password.",
        signupResponse:signupResponse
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
