import { NextResponse } from 'next/server';
import { getToken } from '@/lib/auth';
import { isMockMode } from '@/lib/kaman';
import { getKDLConfig, TABLES } from '@/lib/kdl';
import { prisma, Prisma } from '@/lib/prisma';

const PG_SCHEMA = process.env.PG_SCHEMA || 'public';
// Column names in lib/kdl.ts that differ in the Postgres tables
const COLUMN_RENAMES: Record<string, string> = { linkdin_url: 'linkedin_url' };

const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;
const schemaOf = (schemaName: string) => (schemaName === 'main' ? PG_SCHEMA : schemaName);

/**
 * Initialize the application
 * - Creates any table from lib/kdl.ts TABLES that doesn't exist yet
 */
export async function POST() {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (isMockMode()) {
      return NextResponse.json({
        success: true,
        message: 'Mock mode - no initialization needed',
        config: getKDLConfig(),
      });
    }

    // One query for all tables instead of one per table
    const found = await prisma.$queryRaw<{ table_schema: string; table_name: string }[]>`
      SELECT table_schema, table_name
      FROM information_schema.tables
      WHERE table_schema IN (${Prisma.join([...new Set(TABLES.map((t) => schemaOf(t.schema_name)))])})
    `;
    const existingSet = new Set(found.map((t) => `${t.table_schema}.${t.table_name}`));

    const created: string[] = [];
    const existing: string[] = [];
    const errors: string[] = [];

    for (const table of TABLES) {
      const fullName = `${table.schema_name}.${table.table_name}`;
      const schema = schemaOf(table.schema_name);
      if (existingSet.has(`${schema}.${table.table_name}`)) {
        existing.push(fullName);
        continue;
      }
      try {
        // Identifiers and types come from lib/kdl.ts, not from the request
        const columns = table.columns
          .map((c) => `  ${quoteIdent(COLUMN_RENAMES[c.name] ?? c.name)} ${c.type}${c.nullable === false ? ' NOT NULL' : ''}`)
          .join(',\n');
        await prisma.$executeRawUnsafe(
          `CREATE TABLE IF NOT EXISTS ${quoteIdent(schema)}.${quoteIdent(table.table_name)} (\n${columns}\n)`,
        );
        created.push(fullName);
      } catch (error) {
        console.error(`[Init] createTable ${fullName} failed:`, error);
        errors.push(fullName);
      }
    }

    return NextResponse.json({
      success: errors.length === 0,
      config: getKDLConfig(),
      kdl: { created, existing, errors },
    });
  } catch (error) {
    console.error('[Init] Initialization error:', error);
    return NextResponse.json(
      { error: 'Initialization failed', details: String(error) },
      { status: 500 }
    );
  }
}

export async function GET() {
  // Health check / status
  return NextResponse.json({
    status: 'ok',
    mockMode: isMockMode(),
    config: getKDLConfig(),
  });
}
