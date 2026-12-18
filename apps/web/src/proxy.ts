import { NextResponse, type NextRequest } from "next/server";
export async function proxy(request: NextRequest) {
  const isDashboard = request.nextUrl.pathname.startsWith("/dashboard");
  const isLogin = request.nextUrl.pathname === "/login";
  const isPlatform = request.nextUrl.pathname.startsWith("/platform/organizations");
  const isPlatformLogin = request.nextUrl.pathname === "/platform/login";
  if (!isDashboard && !isLogin && !isPlatform && !isPlatformLogin) return NextResponse.next();

  const platformSession = isPlatform || isPlatformLogin;
  const cookieName = platformSession ? "crm_platform_access" : "crm_access";
  const accessCookie = request.cookies.get(cookieName)?.value;
  const api = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
  const authenticated = accessCookie
    ? await fetch(platformSession ? `${api}/api/platform/organizations` : `${api}/api/auth/me`, {
        headers: { cookie: `${cookieName}=${encodeURIComponent(accessCookie)}` },
        cache: "no-store",
      }).then(async (response) => {
        if (response.ok) return true;
        if (response.status !== 401) return false;
        const payload = await response.json().catch(() => ({}));
        return payload?.error === "ACCESS_TOKEN_EXPIRED";
      }).catch(() => false)
    : false;

  if ((isDashboard || isPlatform) && accessCookie && !authenticated) {
    const url = new URL(platformSession ? "/platform/login" : "/login", request.url);
    if (!platformSession) url.searchParams.set("returnTo", request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  if ((isLogin || isPlatformLogin) && authenticated) {
    return NextResponse.redirect(new URL(platformSession ? "/platform/organizations" : "/dashboard", request.url));
  }
  const response = NextResponse.next();
  if (isDashboard || isPlatform) response.headers.set("Cache-Control", "no-store");
  return response;
}
export const config = { matcher: ["/dashboard/:path*", "/login", "/platform/organizations/:path*", "/platform/login"] };
