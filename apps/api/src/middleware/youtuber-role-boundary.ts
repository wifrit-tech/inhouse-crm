import { isAdmissionRoleSecurityApiAllowed } from "./admission-role-boundary.js";

/** YouTubers are outsiders. They reach only their own portal and their own sign-in, whatever permissions they hold. */
export const isYouTuberApiAllowed = (method: string, path: string) =>
  path.startsWith("/api/youtuber/") || isAdmissionRoleSecurityApiAllowed(method, path);
