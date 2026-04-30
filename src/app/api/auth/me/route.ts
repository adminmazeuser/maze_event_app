import { NextResponse } from 'next/server';
import { getCurrentUser, getToken } from '@/lib/auth';
import { isMockMode } from '@/lib/kaman';

export async function GET() {
  try {
    // const token = await getToken();
    const token = process.env.KAMAN_TOKEN || (await getToken());

    if (!token) {
      return NextResponse.json(
        { error: 'Not authenticated' },
        { status: 401 }
      );
    }

    const user = await getCurrentUser();

    if (!user) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 401 }
      );
    }

    return NextResponse.json({ user });
  } catch (error) {
    console.error('Auth check error:', error);
    return NextResponse.json(
      { error: 'Authentication check failed' },
      { status: 500 }
    );
  }
}
