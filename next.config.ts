import type { NextConfig } from "next";
import path from "path";

// The browser calls /api/* on this origin, and this server proxies it to the backend (gs-hrms-backend), so the session
// cookie and the backend's CSRF origin check see one origin. The browser never talks to the backend or the database.
// - `next dev`: always on; the backend is HRMS_API_URL, or http://localhost:3001.
// - A build (`next build`, Vercel): on only with HRMS_API=on and HRMS_API_URL = the backend's https:// address (the
//   Render service). The backend's APP_ORIGIN must be this site's address, or every write is refused.
//   Without HRMS_API=on the build runs on the built-in demo data with sign-in kept in the browser (e.g. previews).
const DEV = process.env.NODE_ENV === "development";
const API_ON = DEV || process.env.HRMS_API === "on";
const API_URL = (process.env.HRMS_API_URL ?? (DEV ? "http://localhost:3001" : "")).replace(/\/+$/, "");
if (API_ON && !DEV && !API_URL.startsWith("https://")) {
  // Fail the build rather than ship a site whose every call goes nowhere (or over plain http).
  throw new Error("HRMS_API=on needs HRMS_API_URL set to the backend's https:// address");
}

const nextConfig: NextConfig = {
  turbopack: {
    root: path.join(__dirname),
  },
  env: {
    NEXT_PUBLIC_HRMS_API: API_ON ? "on" : "off",
  },
  async rewrites() {
    return API_ON ? [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }] : [];
  },
};

export default nextConfig;
