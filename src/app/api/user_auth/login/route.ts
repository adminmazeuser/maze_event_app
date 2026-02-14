import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcrypt";
import { getKamanClient } from "@/lib/kaman";

interface LoginBody {
  email?: string;
  password?: string;
}

interface SQLQueryResultRaw {
  columns: string[];
  data: unknown[][];
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function toRow(result: SQLQueryResultRaw): Record<string, unknown> | null {
  if (!result?.data || result.data.length === 0) {
    return null;
  }

  const rowValues = result.data[0];
  const row: Record<string, unknown> = {};
  result.columns.forEach((col, idx) => {
    row[col] = rowValues[idx];
  });
  return row;
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as LoginBody;
    const email = (body.email || "").trim().toLowerCase();
    const password = body.password || "";

    if (!email || !password) {
      return NextResponse.json({ error: "Email and password are required" }, { status: 400 });
    }

    if (!isValidEmail(email)) {
      return NextResponse.json({ error: "Invalid email format" }, { status: 400 });
    }

    const lakehouse = process.env.KDL_LAKEHOUSE || "maze_events";
    const kaman = getKamanClient();

    const escapedEmail = email.replace(/'/g, "''");
    console.log("============result================");
    console.log(escapedEmail);
    console.log("============excapedEmail================");

    
    const sql = `SELECT * FROM "main"."users" WHERE "email" = '${escapedEmail}' LIMIT 1`;

    const result = (await kaman.kdl.executeSQL(sql, lakehouse)) as SQLQueryResultRaw;
    const userRow = toRow(result);

    if (!userRow) {
        console.log("==========invalid user email");
        
      return NextResponse.json({ error: "Invalid email or user not found" }, { status: 401 });
    }

    const storedHash = String(userRow.password || "");
    const isPasswordValid = await bcrypt.compare(password, storedHash);
   console.log("Password validation result===================>:", isPasswordValid);
   
    if (!isPasswordValid) {
        console.log("==========invalid user password");

      return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
    }

    const now = new Date().toISOString();
    const userId = Number(userRow.id);
    if (Number.isFinite(userId)) {
      const updateSql = `UPDATE "main"."users" SET "last_login" = '${now}', "updated_at" = '${now}' WHERE "id" = ${userId}`;
      await kaman.kdl.executeSQL(updateSql, lakehouse);
    }

    return NextResponse.json({
      success: true,
      message: "Login successful",
      user: {
        id: String(userRow.id),
        email: String(userRow.email),
      },
    });
  } catch (error) {
    console.error("[User Auth] Login error:", error);
    return NextResponse.json({ error: "Failed to login" }, { status: 500 });
  }
}
