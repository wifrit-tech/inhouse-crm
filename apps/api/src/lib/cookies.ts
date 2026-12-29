import type { Response } from "express";

const secure = process.env.NODE_ENV !== "development";

const common = {
  httpOnly: true,
  secure,
  sameSite: "lax" as const,
  domain: process.env.COOKIE_DOMAIN || undefined,
};

const csrfOptions = {
  httpOnly: false,
  secure,
  sameSite: "lax" as const,
  path: "/",
  domain: process.env.COOKIE_DOMAIN || undefined,
  maxAge: 30 * 24 * 60 * 60 * 1000,
};

export const ACCESS_COOKIE = "crm_access";
export const REFRESH_COOKIE = "crm_refresh";
export const MFA_COOKIE = "crm_mfa";
export const PLATFORM_ACCESS_COOKIE = "crm_platform_access";
export const PLATFORM_REFRESH_COOKIE = "crm_platform_refresh";
export const CSRF_COOKIE = "crm_csrf";
export const INVITE_LINK_COOKIE = "crm_invite_link";
export const RESET_LINK_COOKIE = "crm_reset_link";

export const setSessionCookies = (
  res: Response,
  access: string,
  refresh: string,
) => {
  res.cookie(ACCESS_COOKIE, access, {
    ...common,
    path: "/",
    maxAge: 15 * 60 * 1000,
  });

  res.cookie(REFRESH_COOKIE, refresh, {
    ...common,
    path: "/api/auth",
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
};

export const clearSessionCookies = (res: Response) => {
  res.clearCookie(ACCESS_COOKIE, { ...common, path: "/" });
  res.clearCookie(REFRESH_COOKIE, { ...common, path: "/api/auth" });
  res.clearCookie(MFA_COOKIE, { ...common, path: "/api/auth/mfa" });
};

export const setPlatformSessionCookies = (
  res: Response,
  access: string,
  refresh: string,
) => {
  res.cookie(PLATFORM_ACCESS_COOKIE, access, {
    ...common,
    path: "/api/platform",
    maxAge: 15 * 60 * 1000,
  });

  res.cookie(PLATFORM_REFRESH_COOKIE, refresh, {
    ...common,
    path: "/api/platform/auth",
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
};

export const clearPlatformSessionCookies = (res: Response) => {
  res.clearCookie(PLATFORM_ACCESS_COOKIE, {
    ...common,
    path: "/api/platform",
  });

  res.clearCookie(PLATFORM_REFRESH_COOKIE, {
    ...common,
    path: "/api/platform/auth",
  });
};

export const setMfaCookie = (res: Response, token: string) =>
  res.cookie(MFA_COOKIE, token, {
    ...common,
    path: "/api/auth/mfa",
    maxAge: 5 * 60 * 1000,
  });

/** Holds the token from an emailed link for the next form, so it never stays in the address bar. */
export const setLinkCookie = (res: Response, name: string, token: string) =>
  res.cookie(name, token, { ...common, path: "/api/auth", maxAge: 30 * 60 * 1000 });

export const clearLinkCookie = (res: Response, name: string) =>
  res.clearCookie(name, { ...common, path: "/api/auth" });

export const setCsrfCookie = (res: Response, token: string) =>
  res.cookie(CSRF_COOKIE, token, csrfOptions);
