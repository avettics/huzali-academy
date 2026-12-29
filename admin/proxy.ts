import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";

import { serverClerkConfigState } from "@/lib/auth/clerk-config";

const PUBLIC_ROUTES = ["/sign-in", "/sign-up"];
const isPublicRoute = ({ nextUrl: { pathname } }: NextRequest) =>
  PUBLIC_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));

/*
 * Every route except sign-in and invitation acceptance requires a Clerk
 * session. This is the first line only: the (dashboard) layout then asks
 * the API whether the person is an active administrator.
 * Without valid keys nothing is protected here because nothing protected
 * renders; the layouts show "sign-in isn't available".
 */
const withClerk = clerkMiddleware(async (auth, request) => {
  if (!isPublicRoute(request)) await auth.protect();
});

export default function proxy(request: NextRequest, event: NextFetchEvent) {
  if (!serverClerkConfigState().ok) return NextResponse.next();
  return withClerk(request, event);
}

export const config = {
  matcher: [
    // Skip Next.js internals and static files, unless found in search params.
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes.
    "/(api|trpc)(.*)",
  ],
};
