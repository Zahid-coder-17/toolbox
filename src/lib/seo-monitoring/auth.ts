import { NextResponse } from 'next/server';
import { safeCompare } from '@/middleware';

export const ADMIN_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  Pragma: 'no-cache',
} as const;

/**
 * Defense-in-depth server-side Basic Auth verification for /api/seo/* routes.
 * Never logs credentials or Authorization headers.
 */
export function verifyAdminRequest(request: Request): NextResponse | null {
  const expectedUser = process.env.ADMIN_USERNAME;
  const expectedPass = process.env.ADMIN_PASSWORD;

  if (!expectedUser || !expectedPass || expectedUser.trim() === '' || expectedPass.trim() === '') {
    return NextResponse.json(
      { error: 'Authentication Required' },
      {
        status: 401,
        headers: {
          'WWW-Authenticate': 'Basic realm="ToolBox Admin", charset="UTF-8"',
          ...ADMIN_CACHE_HEADERS,
        },
      }
    );
  }

  const authHeader = request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Basic ')) {
    return NextResponse.json(
      { error: 'Authentication Required' },
      {
        status: 401,
        headers: {
          'WWW-Authenticate': 'Basic realm="ToolBox Admin", charset="UTF-8"',
          ...ADMIN_CACHE_HEADERS,
        },
      }
    );
  }

  try {
    const decoded = Buffer.from(authHeader.slice(6).trim(), 'base64').toString('utf8');
    const colonIndex = decoded.indexOf(':');
    if (colonIndex === -1) {
      return NextResponse.json(
        { error: 'Authentication Required' },
        {
          status: 401,
          headers: {
            'WWW-Authenticate': 'Basic realm="ToolBox Admin", charset="UTF-8"',
            ...ADMIN_CACHE_HEADERS,
          },
        }
      );
    }

    const user = decoded.slice(0, colonIndex);
    const pass = decoded.slice(colonIndex + 1);
    if (safeCompare(user, expectedUser) && safeCompare(pass, expectedPass)) {
      return null;
    }
  } catch {
    // Fall through to 401
  }

  return NextResponse.json(
    { error: 'Authentication Required' },
    {
      status: 401,
      headers: {
        'WWW-Authenticate': 'Basic realm="ToolBox Admin", charset="UTF-8"',
        ...ADMIN_CACHE_HEADERS,
      },
    }
  );
}
