import { NextRequest, NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import { createTable, getLastInsertedRow, insertIntoKDL, updateInKDL, deleteFromKDL, tableExists, TABLES } from "@/lib/kdl";
import { getToken } from "@/lib/auth";
import { decodeJWT } from "@/util";

export async function POST(request: NextRequest) {
  try {
    console.log("\n================ START SUBSCRIBE API ================");

    console.log("[STEP 1] Incoming Request");
    console.log("Method:", request.method);
    console.log("URL:", request.url);

    console.log("\n[STEP 2] Getting Token");

    const token = await getToken();

    console.log("Token Exists:", !!token);

    if (!token) {
      console.error("\n[ERROR] Missing authentication token");

      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      );
    }

    console.log("\n[STEP 3] Decoding JWT");

    const user = await decodeJWT(token);

    console.log("Decoded User:");
    console.log(JSON.stringify(user, null, 2));

    console.log("\n[STEP 4] Checking User Role");

    console.log("User Role:", user?.role);

    // Only subscribers can subscribe to events
    if (user?.role === "admin") {
      console.error("[ERROR] Admin tried subscribing to event");

      return NextResponse.json(
        { error: "Admins already have access to all events" },
        { status: 403 }
      );
    }

    console.log("\n[STEP 5] Parsing Request Body");

    const body = await request.json();

    console.log("Request Body:");
    console.log(body);

    const { event_id } = body;

    console.log("Event ID:", event_id);

    if (!event_id) {
      console.error("[ERROR] event_id missing");

      return NextResponse.json(
        { error: "event_id is required" },
        { status: 400 }
      );
    }

    console.log("\n[STEP 6] Initializing Kaman Client");

    const lakeName = process.env.KDL_LAKEHOUSE || "mazeevents";

    console.log("Lake Name:", lakeName);

    const kaman = getKamanClient(token);

    console.log("Kaman Client Initialized");

    /**
     * ============================================================
     * STEP 7: CHECK EVENT EXISTS
     * ============================================================
     */

    console.log("\n[STEP 7] Checking Event Exists");

    const eventCheckSQL = `
      SELECT id
      FROM "main"."events"
      WHERE id = '${event_id}'
      LIMIT 1
    `;

    console.log("Event Check SQL:");
    console.log(eventCheckSQL);

    const eventResult = await kaman.kdl.executeSQL(
      eventCheckSQL,
      lakeName
    );

    console.log("Event Check Result:");
    console.log(JSON.stringify(eventResult, null, 2));

    if (!eventResult?.data || eventResult.data.length === 0) {
      console.error("[ERROR] Event does not exist");

      return NextResponse.json(
        { error: "Event not found" },
        { status: 400 }
      );
    }

    console.log("Event Exists");

    /**
     * ============================================================
     * STEP 8: CHECK EXISTING SUBSCRIPTION
     * ============================================================
     */

    console.log("\n[STEP 8] Checking Existing Subscription");

    const checkSQL = `
      SELECT id
      FROM "main"."user_events"
      WHERE user_id = ${user.id}
      AND event_id = '${event_id}'
      LIMIT 1
    `;

    console.log("Check Subscription SQL:");
    console.log(checkSQL);

    const existing = await kaman.kdl.executeSQL(
      checkSQL,
      lakeName
    );

    console.log("Existing Subscription Result:");
    console.log(JSON.stringify(existing, null, 2));

    if (existing?.data?.length > 0) {
      console.error("[ERROR] User already subscribed");

      return NextResponse.json(
        { error: "Already subscribed to this event" },
        { status: 409 }
      );
    }

    /**
     * ============================================================
     * STEP 9: GET NEXT ID
     * ============================================================
     */

    console.log("\n[STEP 9] Fetching Last Inserted ID");

    const maxIdSQL = `
      SELECT MAX(id) AS max_id
      FROM "main"."user_events"
    `;

    console.log("Max ID SQL:");
    console.log(maxIdSQL);

    const lastIdResult = await kaman.kdl.executeSQL(
      maxIdSQL,
      lakeName
    );

    console.log("Last ID Result:");
    console.log(JSON.stringify(lastIdResult, null, 2));

    const nextId =
      ((lastIdResult?.data?.[0] as any)?.max_id || 0) + 1;

    console.log("Next Insert ID:", nextId);

    /**
     * ============================================================
     * STEP 10: INSERT SUBSCRIPTION
     * ============================================================
     */

    console.log("\n[STEP 10] Creating Insert Query");

    const subscribedAt = new Date().toISOString();

    console.log("Subscribed At:", subscribedAt);

    const insertSQL = `
      INSERT INTO "main"."user_events"
      ("id", "user_id", "event_id", "subscribed_at")
      VALUES (
        ${nextId},
        ${user.id},
        '${event_id}',
        '${subscribedAt}'
      )
    `;

    console.log("Insert SQL:");
    console.log(insertSQL);

    console.log("\n[STEP 11] Executing Insert Query");

    const insertResult = await kaman.kdl.executeSQL(
      insertSQL,
      lakeName
    );

    console.log("Insert Result:");
    console.log(JSON.stringify(insertResult, null, 2));

    console.log("\n================ SUBSCRIPTION SUCCESS ================");

    const responsePayload = {
      message: "Subscribed successfully",
      data: {
        id: nextId,
        user_id: user.id,
        event_id,
        subscribed_at: subscribedAt,
      },
    };

    console.log("Response Payload:");
    console.log(JSON.stringify(responsePayload, null, 2));

    return NextResponse.json(responsePayload, {
      status: 201,
    });

  } catch (error: any) {
    console.error("\n================ SUBSCRIBE API ERROR ================");

    console.error("Error Object:");
    console.error(error);

    console.error("Error Message:");
    console.error(error?.message);

    console.error("Error Stack:");
    console.error(error?.stack);

    console.error("Error Status:");
    console.error(error?.status);

    if (error.status === 401) {
      console.error("[ERROR] Authentication failed");

      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      );
    }

    console.error("[ERROR] Failed to subscribe to event");

    return NextResponse.json(
      { error: "Failed to subscribe to event" },
      { status: 500 }
    );
  }
}