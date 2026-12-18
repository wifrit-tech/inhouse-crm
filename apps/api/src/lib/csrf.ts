import { randomBytes, timingSafeEqual } from "node:crypto";

export const newCsrfToken = () => randomBytes(32).toString("base64url");

export const csrfTokensMatch = (
  cookieToken: string | undefined,
  headerToken: string | undefined,
) => {
  if (!cookieToken || !headerToken || cookieToken.length !== headerToken.length)
    return false;

  return timingSafeEqual(Buffer.from(cookieToken), Buffer.from(headerToken));
};
