import type { NextConfig } from "next";

/*
 * Deployed, the site and the API are on different domains (Vercel and Render).
 * A cookie set by the API's domain would be a third-party cookie, which browsers
 * block. So the site is built with NEXT_PUBLIC_API_URL=/api and forwards
 * /api/* to the API: the browser only ever talks to the site, and the session
 * cookie is first-party. API_PROXY_TARGET is read when the site is built.
 * Locally neither is set and the browser calls http://localhost:4000 directly.
 */
const apiTarget = process.env.API_PROXY_TARGET?.replace(/\/+$/, "");

const nextConfig: NextConfig = {
  async rewrites() {
    return apiTarget ? [{ source: "/api/:path*", destination: `${apiTarget}/:path*` }] : [];
  },
};

export default nextConfig;
