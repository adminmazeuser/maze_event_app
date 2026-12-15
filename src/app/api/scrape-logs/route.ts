import { NextRequest, NextResponse } from "next/server";
import { prisma, serialize } from "@/lib/prisma";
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
          ? {}
          : Number.isInteger(eventIdNum) && Math.abs(eventIdNum) <= INT4_MAX
            ? { event_id: eventIdNum }
            : { id: { in: [] as number[] } };

      const [rows, count] = await Promise.allSettled([
        prisma.scrape_logs.findMany({
          where,
          orderBy: { scraped_at: "desc" },
          take: limit,
          skip: offset,
        }),
        prisma.scrape_logs.count({ where }),
      ]);
      if (rows.status === "rejected") throw rows.reason;
      // Full rows (old `SELECT *`): keep the __kaman_id column name
      data = serialize(rows.value.map(({ kaman_id, ...rest }) => ({ ...rest, __kaman_id: kaman_id })));
      if (count.status === "rejected") throw count.reason;
      total = count.value;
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
