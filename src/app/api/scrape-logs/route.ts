import { NextRequest, NextResponse } from "next/server";
import { pgDb } from "@/lib/db";
import { getKamanClient } from "@/lib/kaman";
import { getToken } from "@/lib/auth";
import { TABLES } from "@/lib/kdl";

const SCRAPE_LOGS_TABLE = TABLES.find((t) => t.table_name === "scrape_logs");
const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "mazeevents";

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

    const kaman = getKamanClient(token);
    const where = eventId ? `event_id = ${eventId}` : undefined;

    let data: any[] = [];
    let total = 0;
    try {
      const result = await pgDb.query({
        lakeName: KDL_LAKEHOUSE,
        schemaName: SCRAPE_LOGS_TABLE?.schema_name || "main",
        tableName: SCRAPE_LOGS_TABLE?.table_name || "scrape_logs",
        where,
        orderBy: "scraped_at DESC",
        limit,
        offset,
      });
      data = result.data || [];

      const totalResult = await pgDb.query({
        lakeName: KDL_LAKEHOUSE,
        schemaName: SCRAPE_LOGS_TABLE?.schema_name || "main",
        tableName: SCRAPE_LOGS_TABLE?.table_name || "scrape_logs",
        columns: ["COUNT(*) AS total"],
        where,
      });
      total = Number((totalResult.data?.[0] as any)?.total || 0);
    } catch (queryError: any) {
      // Table may not exist yet — return empty
      console.log("Scrape logs query failed (table may not exist):", queryError?.message);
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
