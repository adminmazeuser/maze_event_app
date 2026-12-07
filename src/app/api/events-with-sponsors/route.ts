import { NextRequest, NextResponse } from "next/server";
import { pgDb, sqlText } from "@/lib/db";
import { getKamanClient } from "@/lib/kaman";
import { TABLES } from "@/lib/kdl";
import { getCachedKamanUser, getToken, getUserDataFromCookie } from "@/lib/auth";
import { decodeJWT } from "@/util";

const EVENTS_TABLE = TABLES.find((t) => t.table_name === "events");

const lakeName = process.env.KDL_LAKEHOUSE || "mazeevents";
const schema = EVENTS_TABLE?.schema_name || "main";
const table = EVENTS_TABLE?.table_name || "events";

export async function GET(request: NextRequest) {
  try {
    console.log(
      "\n================ GET EVENTS-WITH-SPONSORS API ================",
    );

    /**
     * ============================================================
     * QUERY PARAMS
     * ============================================================
     */

    const { searchParams } = new URL(request.url);

    const page = Number(
      searchParams.get("page") || 1,
    );

    const limit = Number(
      searchParams.get("limit") || 10,
    );

    const offset = (page - 1) * limit;

    /**
     * MULTIPLE SPONSOR FILTER
     * Example:
     * ?sponsors=Google,Microsoft
     */

    const sponsorsParam =
      searchParams.get("sponsors");

    const sponsorNames =
      sponsorsParam
        ?.split(",")
        .map((s) => s.trim())
        .filter(Boolean) || [];

    /**
     * FREE-TEXT SEARCH
     * Example:
     * ?search=goog
     */

    const searchTerm =
      searchParams.get("search")?.trim() || "";

    /**
     * ============================================================
     * CONFIG
     * ============================================================
     */

    const lakeName =
      process.env.KDL_LAKEHOUSE || "mazeevents";

    /**
     * ============================================================
     * AUTH
     * ============================================================
     */

    const token = await getToken();

    if (!token) {
      return NextResponse.json(
        {
          error: "Authentication required",
        },
        {
          status: 401,
        },
      );
    }

    const kaman =
      getKamanClient(token);

    /**
     * ============================================================
     * USER
     * ============================================================
     */

    // Read the user from the token: the SDK's users.getCurrentUser() calls
    // /api/auth/auth/userinfo, which no longer exists on Kaman.
    const kamanUser = (await getCachedKamanUser(token)) as any;

    const userId =
      kamanUser?.id;

    if (!userId) {
      return NextResponse.json(
        {
          error: "User ID not found",
        },
        {
          status: 400,
        },
      );
    }

    /**
     * ============================================================
     * ROLE CHECK
     * ============================================================
     */

    const roles: string[] =
      Array.isArray(kamanUser.roles)
        ? kamanUser.roles.map(
            (r: any) => r.name,
          )
        : [];

    if (
      !roles.includes("Subscriber")
    ) {
      return NextResponse.json(
        {
          error:
            "Only subscribers can access this API",
        },
        {
          status: 403,
        },
      );
    }

    /**
     * ============================================================
     * FILTERS
     * ============================================================
     */

    const filters: string[] = [
      `ue.user_id = ${sqlText(userId)}`,
    ];

    /**
     * SPONSOR NAME FILTER
     */

    if (sponsorNames.length > 0) {
      const sponsorConditions =
        sponsorNames.map(
          (name) => `
            LOWER(
              COALESCE(
                s.mapped_sponsor_name,
                s.name
              )
            ) LIKE LOWER(
              '%${name.replace(/'/g, "''")}%'
            )
          `,
        );

      filters.push(`
        (
          ${sponsorConditions.join(" OR ")}
        )
      `);
    }

    /**
     * FREE-TEXT SEARCH FILTER
     */

    if (searchTerm) {
      const safeSearch = searchTerm.replace(/'/g, "''");
      filters.push(`
        LOWER(
          COALESCE(
            s.mapped_sponsor_name,
            s.name
          )
        ) LIKE LOWER(
          '%${safeSearch}%'
        )
      `);
    }

    const whereClause = `
      WHERE ${filters.join(" AND ")}
    `;

    /**
     * ============================================================
     * MAIN QUERY
     * ============================================================
     */

    const sponsorsSQL = `
     SELECT
    s.id,
    s.event_id,
    s.name,
    s.logo_url,

    COALESCE(t.tier_name, s.tier) AS tier,

    sp.website_url AS website_url,

    s.changed,

    COALESCE(sp.linkdin_url, s."linkdinUrl") AS "linkdinUrl",

    COALESCE(sp.email, s."contactEmail") AS "contactEmail",

    s.mapped_sponsor_name,
    s.created_at,
    s.updated_at,

    e.name AS event_name,
    e.location,
    e.start_date,
    e.end_date,
    e.status,

    ue.user_id,
    ue.subscribed_at,

    COUNT(*) OVER() AS total_count

FROM "main"."sponsors" s

LEFT JOIN "main"."sponsor_profile" sp
    ON sp.sponsor_id = s.id

LEFT JOIN "main"."mapping_tier_name" tm
    ON LOWER(s.tier) = LOWER(tm.found_name)

LEFT JOIN "main"."tiers" t
    ON tm.tier_id = t.id

INNER JOIN "main"."events" e
    ON s.event_id = e.id

INNER JOIN "main"."user_events" ue
    ON ue.event_id = e.id

 ${whereClause}

      ORDER BY
        CAST(s.id AS INTEGER) ASC

      LIMIT ${limit}
      OFFSET ${offset}
    `;

    console.log(
      "Optimized Sponsors SQL:",
      sponsorsSQL,
    );

    /**
     * ============================================================
     * EXECUTE SINGLE QUERY
     * ============================================================
     */

    const result =
      await pgDb.executeSQL(
        sponsorsSQL,
        lakeName,
      );

    const sponsors =
      result?.data || [];

    /**
     * ============================================================
     * TOTAL COUNT
     * ============================================================
     */

    const total =
      sponsors.length > 0
        ? Number(
            (sponsors[0] as any)
              ?.total_count || 0,
          )
        : 0;

    /**
     * REMOVE total_count FROM RESPONSE
     */

    const cleanedSponsors =
      sponsors.map(
        ({
          total_count,
          ...rest
        }: any) => rest,
      );

    /**
     * ============================================================
     * RESPONSE
     * ============================================================
     */

    return NextResponse.json({
      sponsors: cleanedSponsors,

      filters: {
        sponsors: sponsorNames,
      },

      pagination: {
        page,
        limit,
        total,
        totalPages:
          Math.ceil(
            total / limit,
          ),
      },

      meta: {
        userId,
      },
    });
  } catch (error: any) {
    console.error(
      "\n================ API ERROR ================",
    );

    console.error(error);

    return NextResponse.json(
      {
        error:
          error?.status === 401
            ? "Authentication required"
            : "Failed to retrieve sponsors",

        details:
          error?.message ||
          "Unknown error",
      },
      {
        status:
          error?.status || 500,
      },
    );
  }
}

// import { NextRequest, NextResponse } from "next/server";
// import { getKamanClient } from "@/lib/kaman";
// import { TABLES } from "@/lib/kdl";
// import { getToken, getUserDataFromCookie } from "@/lib/auth";
// import { decodeJWT } from "@/util";

// const EVENTS_TABLE = TABLES.find((t) => t.table_name === "events");

// const lakeName = process.env.KDL_LAKEHOUSE || "mazeevents";
// const schema = EVENTS_TABLE?.schema_name || "main";
// const table = EVENTS_TABLE?.table_name || "events";

// export async function GET(request: NextRequest) {
//   try {
//     console.log(
//       "\n================ GET EVENTS-WITH-SPONSORS API ================",
//     );

//     /**
//      * ============================================================
//      * QUERY PARAMS
//      * ============================================================
//      */

//     const { searchParams } = new URL(request.url);

//     const page = Number(
//       searchParams.get("page") || 1,
//     );

//     const limit = Number(
//       searchParams.get("limit") || 10,
//     );

//     const offset = (page - 1) * limit;

//     /**
//      * MULTIPLE SPONSOR FILTER
//      * Example:
//      * ?sponsors=Google,Microsoft
//      */

//     const sponsorsParam =
//       searchParams.get("sponsors");

//     const sponsorNames =
//       sponsorsParam
//         ?.split(",")
//         .map((s) => s.trim())
//         .filter(Boolean) || [];

//     /**
//      * ============================================================
//      * CONFIG
//      * ============================================================
//      */

//     const lakeName =
//       process.env.KDL_LAKEHOUSE || "mazeevents";

//     /**
//      * ============================================================
//      * AUTH
//      * ============================================================
//      */

//     const token = await getToken();

//     if (!token) {
//       return NextResponse.json(
//         {
//           error: "Authentication required",
//         },
//         {
//           status: 401,
//         },
//       );
//     }

//     const kaman =
//       getKamanClient(token);

//     /**
//      * ============================================================
//      * USER
//      * ============================================================
//      */

//     const kamanUser =
//       (await kaman.users.getCurrentUser()) as any;

//     const userId =
//       kamanUser?.id;

//     if (!userId) {
//       return NextResponse.json(
//         {
//           error: "User ID not found",
//         },
//         {
//           status: 400,
//         },
//       );
//     }

//     /**
//      * ============================================================
//      * ROLE CHECK
//      * ============================================================
//      */

//     const roles: string[] =
//       Array.isArray(kamanUser.roles)
//         ? kamanUser.roles.map(
//             (r: any) => r.name,
//           )
//         : [];

//     if (
//       !roles.includes("Subscriber")
//     ) {
//       return NextResponse.json(
//         {
//           error:
//             "Only subscribers can access this API",
//         },
//         {
//           status: 403,
//         },
//       );
//     }

//     /**
//      * ============================================================
//      * FILTERS
//      * ============================================================
//      */

//     const filters: string[] = [
//       `ue.user_id = ${sqlText(userId)}`,
//     ];

//     /**
//      * SPONSOR NAME FILTER
//      */

//     if (sponsorNames.length > 0) {
//       const sponsorConditions =
//         sponsorNames.map(
//           (name) => `
//             LOWER(
//               COALESCE(
//                 s.mapped_sponsor_name,
//                 s.name
//               )
//             ) LIKE LOWER(
//               '%${name.replace(/'/g, "''")}%'
//             )
//           `,
//         );

//       filters.push(`
//         (
//           ${sponsorConditions.join(" OR ")}
//           OR s.id IS NULL
//         )
//       `);
//     }

//     const whereClause = `
//       WHERE ${filters.join(" AND ")}
//     `;

//     /**
//      * ============================================================
//      * MAIN QUERY
//      * ============================================================
//      */

//     const sponsorsSQL = `
//       SELECT
//         COALESCE(s.id::text, '') AS id,
//         e.id AS event_id,
//         COALESCE(s.name, '') AS name,
//         COALESCE(s.logo_url, '') AS logo_url,
//         COALESCE(s.tier, '') AS tier,
//         COALESCE(s.website_url, '') AS website_url,
//         COALESCE(s.changed, false) AS changed,
//         COALESCE(s."linkdinUrl", '') AS "linkdinUrl",
//         COALESCE(s."contactEmail", '') AS "contactEmail",
//         COALESCE(s.mapped_sponsor_name, '') AS mapped_sponsor_name,
//         COALESCE(s.created_at::text, '') AS created_at,
//         COALESCE(s.updated_at::text, '') AS updated_at,

//         e.name AS event_name,
//         e.location,
//         e.start_date,
//         e.end_date,
//         e.status,

//         ue.user_id,
//         ue.subscribed_at,

//         COUNT(*) OVER() AS total_count

//       FROM "main"."events" e

//       LEFT JOIN "main"."sponsors" s
//         ON e.id = s.event_id

//       INNER JOIN "main"."user_events" ue
//         ON ue.event_id = e.id

//       ${whereClause}

//       ORDER BY
//         e.id ASC,
//         s.id ASC

//       LIMIT ${limit}
//       OFFSET ${offset}
//     `;

//     console.log(
//       "Optimized Sponsors SQL:",
//       sponsorsSQL,
//     );

//     /**
//      * ============================================================
//      * EXECUTE SINGLE QUERY
//      * ============================================================
//      */

//     const result =
//       await pgDb.executeSQL(
//         sponsorsSQL,
//         lakeName,
//       );

//     const sponsors =
//       result?.data || [];

//     /**
//      * ============================================================
//      * TOTAL COUNT
//      * ============================================================
//      */

//     const total =
//       sponsors.length > 0
//         ? Number(
//             (sponsors[0] as any)
//               ?.total_count || 0,
//           )
//         : 0;

//     /**
//      * REMOVE total_count FROM RESPONSE
//      */

//     const cleanedSponsors =
//       sponsors.map(
//         ({
//           total_count,
//           ...rest
//         }: any) => rest,
//       );

//     /**
//      * ============================================================
//      * RESPONSE
//      * ============================================================
//      */

//     return NextResponse.json({
//       sponsors: cleanedSponsors,

//       filters: {
//         sponsors: sponsorNames,
//       },

//       pagination: {
//         page,
//         limit,
//         total,
//         totalPages:
//           Math.ceil(
//             total / limit,
//           ),
//       },

//       meta: {
//         userId,
//       },
//     });
//   } catch (error: any) {
//     console.error(
//       "\n================ API ERROR ================",
//     );

//     console.error(error);

//     return NextResponse.json(
//       {
//         error:
//           error?.status === 401
//             ? "Authentication required"
//             : "Failed to retrieve sponsors",

//         details:
//           error?.message ||
//           "Unknown error",
//       },
//       {
//         status:
//           error?.status || 500,
//       },
//     );
//   }
// }