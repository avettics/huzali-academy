import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/* Clerk's Frontend API host, carried in the publishable key (pk_test_/pk_live_ + base64 "host$"). */
function clerkFrontendApi(key = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "") {
  const encoded = /^pk_(?:test|live)_(.+)$/.exec(key)?.[1];
  if (!encoded) return null;
  const host = Buffer.from(encoded, "base64").toString("utf8").replace(/\$$/, "");
  return /^[a-z0-9.-]+$/i.test(host) ? `https://${host}` : null;
}

function origin(url: string | undefined) {
  try {
    return url ? new URL(url).origin : null;
  } catch {
    return null;
  }
}

/*
 * Content Security Policy, following Clerk's requirements
 * (clerk.com/docs/security/clerk-csp). Without nonces, because pages are
 * prerendered; 'unsafe-inline' scripts are needed by the App Router then.
 */
const clerk = clerkFrontendApi();
const api = origin(process.env.NEXT_PUBLIC_API_URL) ?? "http://localhost:4000";
const clerkProtect = "https://*.protect.clerk.com";
const csp = [
  "default-src 'self'",
  [
    "script-src 'self' 'unsafe-inline'",
    isDev && "'unsafe-eval'",
    clerk,
    "https://challenges.cloudflare.com",
    clerkProtect,
  ],
  ["connect-src 'self'", api, clerk, `${clerkProtect}:*`, "https://clerk-telemetry.com https://*.clerk-telemetry.com"],
  "img-src 'self' https://img.clerk.com data: blob:",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "worker-src 'self' blob:",
  `frame-src 'self' https://challenges.cloudflare.com ${clerkProtect}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  !isDev && "upgrade-insecure-requests",
]
  .map((directive) => (Array.isArray(directive) ? directive.filter(Boolean).join(" ") : directive))
  .filter(Boolean)
  .join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

const nextConfig: NextConfig = {
  // Separate build folders let the end-to-end tests build each configuration side by side.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  env: {
    // Clerk "keyless" mode would silently create a temporary Clerk
    // application when keys are missing. Huzali uses its own instance only.
    NEXT_PUBLIC_CLERK_KEYLESS_DISABLED: "true",
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
