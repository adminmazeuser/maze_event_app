import { NextResponse } from 'next/server';
import { getToken } from '@/lib/auth';
import { isMockMode } from '@/lib/kaman';
import { getKDLConfig, TABLES } from '@/lib/kdl';
import { listTables } from '@/lib/kdlDb';

/**
 * Initialization check
 * - Reports which tables from lib/kdl.ts TABLES exist in the lake schema.
 *   The lake's tables are created and managed on the Kaman platform, so
 *   missing tables are reported, not created.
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

    const existingSet = new Set(await listTables());

    const existing: string[] = [];
    const missing: string[] = [];
    for (const table of TABLES) {
      const fullName = `${table.schema_name}.${table.table_name}`;
      (existingSet.has(table.table_name) ? existing : missing).push(fullName);
    }
    if (missing.length > 0) {
      console.warn('[Init] Tables missing from the lake:', missing.join(', '));
    }

    return NextResponse.json({
      success: missing.length === 0,
      config: getKDLConfig(),
      kdl: { created: [], existing, errors: missing },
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
