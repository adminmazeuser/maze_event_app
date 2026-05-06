import { NextRequest, NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import {
  createTable,
  getLastInsertedRow,
  insertIntoKDL,
  updateInKDL,
  deleteFromKDL,
  tableExists,
  TABLES,
} from "@/lib/kdl";
import { getToken, getUserDataFromCookie } from "@/lib/auth";
import { decodeJWT } from "@/util";

const SPONSORS_TABLE = TABLES.find((t) => t.table_name === "sponsors");
const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "mazeevents";

export async function GET(request: NextRequest) {
  try {
    console.log("\n================ GET SPONSORS API ================");

    /**
     * ============================================================
     * STEP 1: QUERY PARAMS
     * ============================================================
     */

    console.log("STEP 1: Parsing query params");

    const { searchParams } = new URL(request.url);

    console.log("Raw URL:", request.url);

    const page = parseInt(searchParams.get("page") || "1", 10);
    console.log("page:", page);

    const limit = parseInt(searchParams.get("limit") || "100", 10);
    console.log("limit:", limit);

    const offset = (page - 1) * limit;
    console.log("offset:", offset);

    const eventId = searchParams.get("event_id");
    console.log("eventId:", eventId);

    const tier = searchParams.get("tier");
    console.log("tier:", tier);

    const changed = searchParams.get("changed");
    console.log("changed:", changed);

    /**
     * ============================================================
     * STEP 2: AUTH
     * ============================================================
     */

    console.log("\nSTEP 2: Getting auth token");

    const token = await getToken();
    console.log("Token:", token);

    console.log("token exists:", !!token);

    if (!token) {
      console.log("No token found");

      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    /**
     * ============================================================
     * STEP 3: RESOLVE USER + EFFECTIVE ROLE
     * ============================================================
     */

    console.log("\nSTEP 3: Resolving user");

    let user: any = getUserDataFromCookie();

    console.log("User from cookie:", user);

    if (!user) {
      console.log("User not found in cookie, fetching from Kaman API");

      try {
        const kamanUser = (await getKamanClient(
          token,
        ).users.getCurrentUser()) as any;

        console.log("Kaman user response:", kamanUser);

        user = {
          id: String(kamanUser.id || kamanUser.sub || ""),
          roles: Array.isArray(kamanUser.roles) ? kamanUser.roles : [],
        };

        console.log("Normalized user:", user);
      } catch (e) {
        console.error("Failed to fetch user from API:", e);
      }
    }

    console.log("Decoding JWT");

    const decoded = decodeJWT(token);

    console.log("Decoded JWT:", decoded);

    const userId: string | number | null = decoded?.id ?? null;

    console.log("Resolved userId:", userId);

    const roleNames: string[] = user?.roles?.map((r: any) => r.name) || [];

    console.log("roleNames:", roleNames);

    const isAdmin =
      roleNames.includes("Admin") || roleNames.includes("Client Administrator");

    console.log("isAdmin:", isAdmin);

    const effectiveRole: "admin" | "subscriber" = isAdmin
      ? "admin"
      : "subscriber";

    console.log("effectiveRole:", effectiveRole);

    /**
     * ============================================================
     * STEP 4: BUILD EXTRA FILTERS
     * ============================================================
     */

    console.log("\nSTEP 4: Building filters");

    const aliasedFilters: string[] = [];

    if (eventId) {
      aliasedFilters.push(`s.event_id = ${eventId}`);
      console.log("Added aliased event filter");
    }

    if (tier) {
      aliasedFilters.push(`s.tier = '${tier.replace(/'/g, "''")}'`);

      console.log("Added aliased tier filter");
    }

    if (changed === "true") {
      aliasedFilters.push(`s.changed = true`);

      console.log("Added aliased changed=true filter");
    }

    if (changed === "false") {
      aliasedFilters.push(`s.changed = false`);

      console.log("Added aliased changed=false filter");
    }

    console.log("aliasedFilters:", aliasedFilters);

    const plainFilters: string[] = [];

    if (eventId) {
      plainFilters.push(`event_id = ${eventId}`);

      console.log("Added plain event filter");
    }

    if (tier) {
      plainFilters.push(`tier = '${tier.replace(/'/g, "''")}'`);

      console.log("Added plain tier filter");
    }

    if (changed === "true") {
      plainFilters.push(`changed = true`);

      console.log("Added plain changed=true filter");
    }

    if (changed === "false") {
      plainFilters.push(`changed = false`);

      console.log("Added plain changed=false filter");
    }

    console.log("plainFilters:", plainFilters);

    const kaman = getKamanClient(token);

    console.log("Kaman client initialized");

    let data: any[] = [];
    let total = 0;

    try {
      if (effectiveRole === "admin") {
        /**
         * ============================================================
         * STEP 5A: ADMIN
         * ============================================================
         */

        console.log("\nSTEP 5A: ADMIN FLOW");

        const aliasedAdminFilters = plainFilters.map((filter) =>
          filter.replace(/\b(tier|changed|name|event_id|id)\b/g, "s.$1"),
        );

        const adminWhere =
          aliasedAdminFilters.length > 0
            ? `WHERE ${aliasedAdminFilters.join(" AND ")}`
            : "";

        console.log("Admin where clause:", adminWhere);

        const adminDataSQL = `
  SELECT DISTINCT ON (
    s.event_id,
    COALESCE(s.mapped_sponsor_name, s.name)
  )
    s.id,
    s.event_id,
    s.name AS name,
    s.name AS original_name,
    s.logo_url,
    s.tier,
    s.website_url,
    s.changed,
    s."linkdinUrl",
    s."contactEmail",
    s.description,
    s.auto_refresh,
    s.mapped_sponsor_name,
    s.created_at,
    s.updated_at,
    e.name AS event_name,
    e.location AS event_location,
    e.start_date AS event_start_date,
    e.end_date AS event_end_date,
    e.sponsors_portal_link AS event_sponsors_portal_link,
    e.isFree AS event_isFree,
    e.status AS event_status
  FROM "main"."sponsors" s
  LEFT JOIN "main"."events" e
  ON CAST(s.event_id AS VARCHAR) = CAST(e.id AS VARCHAR)
  ${adminWhere}
  ORDER BY
    s.event_id,
    COALESCE(s.mapped_sponsor_name, s.name),
    (s.mapped_sponsor_name IS NOT NULL) DESC,
    s.created_at DESC
  LIMIT ${limit}
  OFFSET ${offset}
`;




        const adminCountSQL = `
          SELECT COUNT(*) AS total
          FROM "main"."sponsors" s
          ${adminWhere}
        `;

        const [result, countResult] = await Promise.all([
          kaman.kdl.executeSQL(adminDataSQL, KDL_LAKEHOUSE),
          kaman.kdl.executeSQL(adminCountSQL, KDL_LAKEHOUSE),
        ]);

        console.log("Admin sponsors result:", result);

        console.log("Admin count result:", countResult);

        data = result.data || [];

        total = Number((countResult.data?.[0] as any)?.total || 0);

        console.log("Admin total:", total);
      } else {
        /**
         * ============================================================
         * STEP 5B: SUBSCRIBER
         * ============================================================
         */

        console.log("\nSTEP 5B: SUBSCRIBER FLOW");

        if (!userId) {
          console.log("Missing userId");

          return NextResponse.json(
            { error: "Cannot determine user identity" },
            { status: 401 },
          );
        }

        const extraWhere =
          aliasedFilters.length > 0
            ? `AND ${aliasedFilters.join(" AND ")}`
            : "";

        console.log("extraWhere:", extraWhere);

      const dataSQL = `
  SELECT DISTINCT ON (
    s.event_id,
    COALESCE(s.mapped_sponsor_name, s.name)
  )
    s.id,
    s.event_id,
    s.name AS name,
    s.name AS original_name,
    s.logo_url,
    s.tier,
    s.website_url,
    s.changed,
    s."linkdinUrl",
    s."contactEmail",
    s.description,
    s.mapped_sponsor_name,
    s.created_at,
    s.updated_at

  FROM "main"."sponsors" s

  INNER JOIN "main"."user_events" ue
    ON CAST(s.event_id AS VARCHAR) = CAST(ue.event_id AS VARCHAR)

  LEFT JOIN "main"."events" e
    ON CAST(s.event_id AS VARCHAR) = CAST(e.id AS VARCHAR)

  WHERE ue.user_id = ${userId}
  ${extraWhere}

  ORDER BY
    s.event_id,
    COALESCE(s.mapped_sponsor_name, s.name),
    (s.mapped_sponsor_name IS NOT NULL) DESC,
    s.created_at DESC

  LIMIT ${limit}
  OFFSET ${offset}
`;
        console.log("Subscriber data SQL:", dataSQL);

        const countSQL = `
          SELECT COUNT(DISTINCT s.id) AS total
          FROM "main"."sponsors" s
          INNER JOIN "main"."user_events" ue
            ON CAST(s.event_id AS VARCHAR) = CAST(ue.event_id AS VARCHAR)
          WHERE ue.user_id = ${userId}
          ${extraWhere}
        `;

        console.log("Subscriber count SQL:", countSQL);

        const [result, countResult] = await Promise.all([
          kaman.kdl.executeSQL(dataSQL, KDL_LAKEHOUSE),

          kaman.kdl.executeSQL(countSQL, KDL_LAKEHOUSE),
        ]);

        console.log("Subscriber sponsors result:", result);

        console.log("Subscriber count result:", countResult);

        data = result?.data || [];
        console.log("data.length =================>",data.length);
        

        total = Number((countResult?.data?.[0] as any)?.total || 0);

        console.log("Subscriber total:", total);
      }
    } catch (queryError: any) {
      console.error("Sponsors query failed:", queryError?.message);

      console.error("Full query error:", queryError);
    }

    /**
     * ============================================================
     * STEP 6: RESPONSE
     * ============================================================
     */

    console.log("\nSTEP 6: Sending response");

    console.log("Final data length:", data.length);

    console.log("Final total:", total);

    console.log("Response meta:", {
      effectiveRole,
      userId,
    });

    return NextResponse.json({
      data,
      pagination: {
        page,
        limit,
        total,
      },
      meta: {
        effectiveRole,
        userId,
      },
    });
  } catch (error: any) {
    console.error("Error retrieving sponsors:", error);

    if (error.status === 401) {
      console.log("Returning 401");

      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    console.log("Returning 500");

    return NextResponse.json(
      { error: "Failed to retrieve sponsors" },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    console.log("===================sponsor create=================");

    const body = await request.json();

    if (!body.event_id || !body.name) {
      return NextResponse.json(
        { error: "event_id and name are required" },
        { status: 400 },
      );
    }

    const token: any = await getToken();

    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    const exists = await tableExists(token, "main", "sponsors");

    if (!exists) {
      const tableDef = TABLES.find((t) => t.table_name === "sponsors");

      if (tableDef) {
        await createTable(token, tableDef);
      }
    }

    const lastRow = await getLastInsertedRow(
      token,
      KDL_LAKEHOUSE,
      "sponsors",
      "main",
    );

    const lastIdRaw = lastRow?.id;
    console.log("=============LastIdRow==============");
    console.log(lastIdRaw);
    console.log("=============LastIdRow==============");

    const lastId =
      typeof lastIdRaw === "number" ? lastIdRaw : Number(lastIdRaw || 0);

    const nextId = Number.isFinite(lastId) ? lastId + 1 : 1;

    const now = new Date().toISOString();
    console.log("======================body===================");
    console.log(body);
    console.log("======================body===================");

    const sponsorData = {
      id: nextId,
      event_id: body.event_id,
      name: body.name,

      logo_url: body.logo_url || null,
      tier: body.tier || null,
      website_url: body.website_url || null,

      // NEW COLUMNS
      linkdinUrl: body.linkdinUrl || null,
      contactEmail: body.contactEmail || null,
      description: body.description || null,

      changed: body.changed ?? false,

      created_at: now,
      updated_at: now,
    };

    const response = await insertIntoKDL(token, "sponsors", [sponsorData]);
    console.log("===============response", response);

    return NextResponse.json(sponsorData, { status: 201 });
  } catch (error) {
    console.error("Error creating sponsor:", error);

    return NextResponse.json(
      { error: "Failed to create sponsor" },
      { status: 500 },
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();

    if (!body.id) {
      return NextResponse.json(
        { error: "Sponsor ID is required" },
        { status: 400 },
      );
    }

    const token = await getToken();

    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    const kaman = getKamanClient(token);

    const existing = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "sponsors",
      where: `id = ${body.id}`,
    });
console.log("===============existing===============")
console.log(existing);
console.log("===============existing===============")



    if (existing.data.length === 0) {
      return NextResponse.json({ error: "Sponsor not found" }, { status: 404 });
    }

    const success = await updateInKDL(
      token as string,
      "sponsors",
      {
        name: body.name,
        logo_url: body.logo_url,
        tier: body.tier,
        website_url: body.website_url,

        // NEW COLUMNS
        linkdinUrl: body.linkdinUrl,
        contactEmail: body.contactEmail,
        description: body.description,

        changed: body.changed ?? false,

        updated_at: new Date().toISOString(),
      },
      `id = ${body.id}`,
    );

    if (!success) {
      return NextResponse.json(
        { error: "Failed to update sponsor" },
        { status: 500 },
      );
    }

    return NextResponse.json({
      message: "Sponsor updated successfully",
    });
  } catch (error) {
    console.error("Error updating sponsor:", error);

    return NextResponse.json(
      { error: "Failed to update sponsor" },
      { status: 500 },
    );
  }
}
// PATCH: Toggle auto_refresh for a sponsor by ID
export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const { id, auto_refresh } = body;

    if (!id) {
      return NextResponse.json(
        { error: "Sponsor ID is required" },
        { status: 400 },
      );
    }

    if (typeof auto_refresh !== "boolean") {
      return NextResponse.json(
        { error: "auto_refresh must be a boolean (true or false)" },
        { status: 400 },
      );
    }

    const token = await getToken();

    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    const kaman = getKamanClient(token);

    // Verify sponsor exists
    const existing = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "sponsors",
      where: `id = ${id}`,
    });

    if (!existing.data || existing.data.length === 0) {
      return NextResponse.json(
        { error: "Sponsor not found" },
        { status: 404 },
      );
    }

    const success = await updateInKDL(
      token,
      "sponsors",
      {
        auto_refresh,
        updated_at: new Date().toISOString(),
      },
      `id = ${id}`,
    );

    if (!success) {
      return NextResponse.json(
        { error: "Failed to update sponsor auto_refresh" },
        { status: 500 },
      );
    }

    return NextResponse.json({
      message: `Auto-refresh ${auto_refresh ? "enabled" : "disabled"} successfully`,
      id,
      auto_refresh,
    });
  } catch (error) {
    console.error("Error toggling auto_refresh:", error);
    return NextResponse.json(
      { error: "Failed to toggle auto_refresh" },
      { status: 500 },
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { error: "Sponsor ID is required" },
        { status: 400 },
      );
    }

    const token = await getToken();
    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    const kaman = getKamanClient(token);

    const existing = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "sponsors",
      where: `id = ${id}`,
    });

    if (existing.data.length === 0) {
      return NextResponse.json({ error: "Sponsor not found" }, { status: 404 });
    }

    const success = await deleteFromKDL(
      token as string,
      "sponsors",
      `id = ${id}`,
    );

    if (!success) {
      return NextResponse.json(
        { error: "Failed to delete sponsor" },
        { status: 500 },
      );
    }

    return NextResponse.json({ message: "Sponsor deleted successfully" });
  } catch (error) {
    console.error("Error deleting sponsor:", error);
    return NextResponse.json(
      { error: "Failed to delete sponsor" },
      { status: 500 },
    );
  }
}
