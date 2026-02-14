import { NextRequest, NextResponse } from "next/server";
import {
  createTable,
  getLastInsertedRow,
  insertIntoKDL,
  tableExists,
  TABLES,
} from "@/lib/kdl";
import { getToken } from "@/lib/auth";
import bcrypt from "bcrypt";

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export async function POST(request: NextRequest) {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const email = isValidEmail(body.email || "") ? body.email : null;

    if (!email || !body.password) {
      return NextResponse.json(
        { error: "Email, password, and name are required" },
        { status: 400 },
      );
    }

    const hashedPassword = await bcrypt.hash(body.password, 10);
    try {
      // Check if category_values table exists, create if not
      const exists = await tableExists(token, "main", "users");
      if (!exists) {
        console.log("[Category Value] Table doesn't exist, creating...");
        const tableDefinition = TABLES.find((t) => t.table_name === "users");
        if (tableDefinition) {
          await createTable(token, tableDefinition);
          console.log("[Category Value] Table created successfully");
        }
      }
      const lakehouse = process.env.KDL_LAKEHOUSE || "maze_events";
      const lastRow = await getLastInsertedRow(token, lakehouse, "users", "main");
      console.log("==========lastrow==============");
      console.log(lastRow);
      console.log("==========lastrow==============");

      
      const lastIdRaw = lastRow?.id;
      const lastId = typeof lastIdRaw === "number" ? lastIdRaw : Number(lastIdRaw || 0);
      const nextId = Number.isFinite(lastId) ? lastId + 1 : 1;

      const valueData = {
        id: nextId,
        email: body.email,
        password: hashedPassword,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      console.log(" Creating value:", valueData);
      const result = await insertIntoKDL(token, "users", [valueData]);
      console.log(" Insert result:", result);

      return NextResponse.json(valueData, { status: 201 });
    } catch (error) {
      console.error("[User] KDL insert error:", error);
      return NextResponse.json(
        { error: "Failed to create category value" },
        { status: 500 },
      );
    }
  } catch (error) {
    console.error("Category value creation error:", error);
    return NextResponse.json(
      { error: "Failed to create category value" },
      { status: 500 },
    );
  }
}
