import type { NextConfig } from "next";

// Content-Security-Policy — started in Report-Only so it can't break the live
// site; allowlists the third parties we load (Clerk, Stripe, Supabase, analytics).
// Validate in the browser console, then flip to enforcing `Content-Security-Policy`.
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://*.clerk.accounts.dev https://*.clerk.com https://js.stripe.com https://*.posthog.com https://www.googletagmanager.com https://www.google-analytics.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.supabase.co https://*.clerk.com",
  "font-src 'self' data:",
  "connect-src 'self' https://*.supabase.co https://*.clerk.accounts.dev https://*.clerk.com https://api.stripe.com https://*.posthog.com https://www.google-analytics.com",
  "frame-src https://js.stripe.com https://*.clerk.com",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'"
].join("; ");

const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "Content-Security-Policy-Report-Only", value: CSP_REPORT_ONLY }
];

const nextConfig: NextConfig = {
  serverExternalPackages: ["pdfjs-dist", "@napi-rs/canvas"],
  outputFileTracingIncludes: {
    "/api/upload-artwork": ["./node_modules/pdfjs-dist/standard_fonts/**/*", "./node_modules/pdfjs-dist/cmaps/**/*", "./node_modules/pdfjs-dist/wasm/**/*", "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs", "./node_modules/@napi-rs/canvas/**/*", "./node_modules/@napi-rs/canvas-*/**/*"],
    "/api/checkout": ["./public/plates/*/front.webp", "./public/plates/*/back.webp"],
    "/api/admin/factory-release": ["./public/plates/**/*", "./public/brand/fonts/*.ttf", "./public/brand/logos/moa-logo.png"],
    "/api/admin/tech-pack": ["./public/plates/**/*", "./public/brand/fonts/*.ttf", "./public/brand/logos/moa-logo.png"],
  },
  // Launch mode is known to browser code too (cart, promo banners).
  env: { NEXT_PUBLIC_EXPRESS: process.env.EXPRESS_CHECKOUT ?? "" },
  productionBrowserSourceMaps: false, // don't ship source maps to the browser
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "ntppmyydbmwweosuavuw.supabase.co",
        pathname: "/storage/v1/object/**" // public + signed object paths
      }
    ]
  },
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      // Private surfaces must never be indexed.
      { source: "/orders/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      { source: "/adjust/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      { source: "/admin/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      // Mockup plates are versioned (?v=<content hash>): cache for a year at the edge and in browsers.
      { source: "/plates/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      // 3D models, fabric and masks carry ?v= (lib/studio3d.ts).
      { source: "/studio3d/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] }
    ];
  }
};

export default nextConfig;
