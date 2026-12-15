import { NextResponse, type NextRequest } from 'next/server';

/* Runs before next.config.ts forwards /api/* to the backend. Hosted, the backend cannot tell the visitor's IP from
   X-Forwarded-For (Vercel passes on what the browser sends), so it believes Vercel's X-Real-IP only on a request that
   carries the shared secret in X-HRMS-Proxy-Secret (gs-hrms-backend core/http/client-ip.ts). This sets that header on
   every forwarded API call, replacing anything a visitor sent; without FRONTEND_PROXY_SECRET (local, previews) it removes
   it. The secret is a server-only setting (never NEXT_PUBLIC_), the same value as FRONTEND_PROXY_SECRET on the backend. */

const HEADER = 'x-hrms-proxy-secret';

export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  const secret = process.env.FRONTEND_PROXY_SECRET;
  if (secret) headers.set(HEADER, secret);
  else headers.delete(HEADER);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: '/api/:path*',
};
