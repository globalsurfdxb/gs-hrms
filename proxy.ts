import { NextResponse, type NextRequest } from 'next/server';

/* Runs before next.config.ts forwards /api/* to the backend. Hosted, the backend cannot tell the visitor's IP from
   X-Forwarded-For (Vercel passes on what the browser sends) nor from X-Real-IP (on the forwarded request it holds
   Vercel's own address, checked 2026-12-16). Here, X-Real-IP is still Vercel's record of the visitor, so this copies it
   into X-HRMS-Client-IP and adds the shared secret in X-HRMS-Proxy-Secret; the backend believes the address only on a
   request that carries the secret (gs-hrms-backend core/http/client-ip.ts). Both headers are set on every forwarded API
   call, replacing anything a visitor sent; without FRONTEND_PROXY_SECRET (local, previews) both are removed. The secret
   is a server-only setting (never NEXT_PUBLIC_), the same value as FRONTEND_PROXY_SECRET on the backend. */

const SECRET_HEADER = 'x-hrms-proxy-secret';
const CLIENT_IP_HEADER = 'x-hrms-client-ip';

export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.delete(SECRET_HEADER);
  headers.delete(CLIENT_IP_HEADER);
  const secret = process.env.FRONTEND_PROXY_SECRET;
  const visitorIp = request.headers.get('x-real-ip')?.trim();
  if (secret && visitorIp) {
    headers.set(SECRET_HEADER, secret);
    headers.set(CLIENT_IP_HEADER, visitorIp);
  }
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: '/api/:path*',
};
