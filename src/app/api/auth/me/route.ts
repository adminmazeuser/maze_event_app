import { NextResponse } from 'next/server';
import { getCachedKamanUser, getCurrentUser, getToken } from '@/lib/auth';
import { getKamanClient, isMockMode } from '@/lib/kaman';
import type { User } from '@/types';

export async function GET() {
  try {
    const token = await getToken();

    if (!token) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    }

    // The token must still be valid (not expired / known to Kaman), not just present.
    // Cached per token for a minute, so this adds no round trip on repeat calls.
    if (!isMockMode() && !(await getCachedKamanUser(token))) {
      return NextResponse.json({ error: 'Session expired' }, { status: 401 });
    }

    // Try cookie first
    let user: User | null = await getCurrentUser();

    // Fallback: fetch from Kaman API using the token
    if (!user) {
      try {
        const kamanUser = await getKamanClient(token).users.getCurrentUser() as any;
        user = {
          id: String(kamanUser.id || kamanUser.sub || ''),
          email: kamanUser.email || '',
          name: kamanUser.name || kamanUser.username || kamanUser.firstName || '',
          roles: Array.isArray(kamanUser.roles) ? kamanUser.roles : [],
          companyId: String(kamanUser.clientId || ''),
          companyName: kamanUser.companyName || '',
        };
      } catch {
        return NextResponse.json({ error: 'User not found' }, { status: 401 });
      }
    }

    return NextResponse.json({ user });
  } catch (error) {
    console.error('Auth check error:', error);
    return NextResponse.json({ error: 'Authentication check failed' }, { status: 500 });
  }
}
