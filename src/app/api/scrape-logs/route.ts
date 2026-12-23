import { NextRequest, NextResponse } from "next/server";
import { query, sql } from "@/lib/kdlDb";
import { getToken } from "@/lib/auth";

const INT4_MAX = 2147483647;

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get("page") || "1", 10);
    const limit = parseInt(searchParams.get("limit") || "20", 10);
    const offset = (page - 1) * limit;
    const eventId = searchParams.get("event_id");

    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    let data: any[] = [];
    let total = 0;
    try {
      // Invalid paging / event_id made the old SQL fail → empty result
      const eventIdNum = eventId ? Number(eventId) : undefined;
      if (
        Number.isNaN(limit) ||
        Number.isNaN(offset) ||
        limit < 0 ||
        offset < 0 ||
        (eventIdNum !== undefined && !Number.isFinite(eventIdNum))
      ) {
        throw new Error("Invalid page, limit or event_id");
      }
      // A non-integer / out-of-range event_id matches no rows
      const where =
        eventIdNum === undefined
          ? sql``
          : Number.isInteger(eventIdNum) && Math.abs(eventIdNum) <= INT4_MAX
            ? sql`WHERE event_id = ${eventIdNum}`
            : sql`WHERE FALSE`;

      const [rows, count] = await Promise.allSettled([
        query(sql`
          SELECT * FROM scrape_logs
          ${where}
          ORDER BY scraped_at DESC
          LIMIT ${limit} OFFSET ${offset}
        `),
        query<{ total: number }>(sql`SELECT COUNT(*) AS total FROM scrape_logs ${where}`),
      ]);
      if (rows.status === "rejected") throw rows.reason;
      data = rows.value;
      if (count.status === "rejected") throw count.reason;
      total = Number(count.value[0]?.total ?? 0);
    } catch (queryError: any) {
      console.error("Scrape logs query failed:", queryError?.message);
    }

    return NextResponse.json({
      data,
      pagination: { page, limit, total },
    });
  } catch (error: any) {
    console.error("Error retrieving scrape logs:", error);
    if (error.status === 401) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    return NextResponse.json({ error: "Failed to retrieve scrape logs" }, { status: 500 });
  }
}
