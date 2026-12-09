import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Keep the Neon/Prisma stack out of the server bundle: when Next bundles
  // `ws`, its native mask helper breaks ("b.mask is not a function") and
  // every Prisma query inside the Next server fails, while the same code
  // works standalone. Loading these from node_modules at runtime fixes
  // server-side Prisma for SSR pages AND future API routes (SEO port,
  // 2026-10-26).
  serverExternalPackages: [
    'ws',
    '@neondatabase/serverless',
    '@prisma/adapter-neon',
    '@prisma/client',
  ],
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '*.public.blob.vercel-storage.com' },
      { protocol: 'https', hostname: 'picsum.photos' },
      { protocol: 'https', hostname: 'api.dicebear.com' },
      { protocol: 'https', hostname: 'transparenttextures.com' },
    ],
  },
  // Security headers on every response (WS1 passive finding, 2026-12-05).
  // Tuned conservatively so the store keeps working: the app is fully
  // same-origin (auth is proxied through /api/auth, uploads are served
  // from /api/uploads), images additionally come from the public Blob CDN
  // and the avatar/placeholder hosts already allow-listed below, and the
  // PWA + inline theme bootstrap need inline script/style. frame-ancestors
  // 'none' + X-Frame-Options DENY block clickjacking; the store is never
  // iframed by design.
  async headers() {
    const csp = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "img-src 'self' data: blob: https://*.public.blob.vercel-storage.com https://picsum.photos https://api.dicebear.com https://transparenttextures.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "connect-src 'self'",
      "worker-src 'self' blob:",
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; ");
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        ],
      },
    ];
  },
  // Browsers probe /favicon.ico by default. On Vercel the app-router route
  // at src/app/favicon.ico/route.ts is shadowed by the platform's static
  // favicon handling (bare 404), so redirect at the config/platform level
  // instead — /icon (app/icon.tsx) is the site's real icon and serves 200.
  //
  // /shop (problem hunt L1, 2026-12-09): the conventional shop URL —
  // shared links, typed URLs and old bookmarks land there; the catalog
  // itself lives at /product, so send them on instead of 404ing.
  // (/category/<slug> is handled by its route handler, which maps the
  // slug to the category name the catalog understands.)
  async redirects() {
    return [
      { source: '/favicon.ico', destination: '/icon', permanent: false },
      { source: '/shop', destination: '/product', permanent: true },
    ];
  },
};

export default nextConfig;
