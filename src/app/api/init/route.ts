import { NextRequest, NextResponse } from 'next/server';
import { getToken } from '@/lib/auth';
import { isMockMode } from '@/lib/kaman';
import { initializeKDLTables, getKDLConfig } from '@/lib/kdl';
import { log } from 'console';
import { getKamanClient } from "@/lib/kaman";


/**
 * Initialize ShipGPT application
 * - Creates KDL tables if they don't exist
 */
const kamanToken = process.env.KAMAN_API_KEY;
export async function POST(request: NextRequest) {
  try {
    //  const kaman: any = getKamanClient(kamanToken);

    const token = await getToken();
log("=============== init token================");
log(token);

log("=============== in it token================");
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

    console.log('[Init] Initializing ShipGPT...');

    // Initialize KDL tables
    const kdlResult = await initializeKDLTables(token);
    log("===============KDL initialization result================");
    log( kdlResult);
    log("===============KDL initialization result================");

    console.log('[Init] KDL initialization result:', kdlResult);

    return NextResponse.json({
      success: kdlResult.success,
      config: getKDLConfig(),
      kdl: {
        created: kdlResult.created,
        existing: kdlResult.existing,
        errors: kdlResult.errors,
      },
    });
  } catch (error) {
    console.error('[Init] Initialization error:', error);
    return NextResponse.json(
      { error: 'Initialization failed', details: String(error) },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  // Health check / status
  return NextResponse.json({
    status: 'ok',
    mockMode: isMockMode(),
    config: getKDLConfig(),
  });
}
