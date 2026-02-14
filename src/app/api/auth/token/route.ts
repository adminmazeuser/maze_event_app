import { NextRequest, NextResponse } from 'next/server';
import { getToken } from '@/lib/auth';

/**
 * Get the current user's token for client-side use
 * This is needed for the chatbot component which runs client-side
 */
export async function GET(request: NextRequest) {
  try {
    const token = await getToken();

    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    return NextResponse.json({ token });
  } catch (error) {
    console.error('Token fetch error:', error);
    return NextResponse.json(
      { error: 'Failed to get token' },
      { status: 500 }
    );
  }
}
