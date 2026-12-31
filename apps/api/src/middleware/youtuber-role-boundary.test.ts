import assert from "node:assert/strict";
import test from "node:test";
import { isYouTuberApiAllowed } from "./youtuber-role-boundary.js";

test("YouTubers reach only their portal and their own sign-in", () => {
  for (const [method, path] of [
    ["GET", "/api/youtuber/me/dashboard"],
    ["GET", "/api/auth/me"],
    ["POST", "/api/auth/logout"],
  ] as const)
    assert.equal(isYouTuberApiAllowed(method, path), true, path);

  for (const [method, path] of [
    ["GET", "/api/crm/leads"],
    ["GET", "/api/organization/youtubers"],
    ["POST", "/api/organization/youtubers"],
    ["GET", "/api/organization/employees"],
    ["GET", "/api/organization/students"],
    ["GET", "/api/student/me"],
    ["GET", "/api/notifications"],
    ["POST", "/api/auth/invite"],
    ["POST", "/api/auth/set-password"],
    ["GET", "/api/youtubers"],
  ] as const)
    assert.equal(isYouTuberApiAllowed(method, path), false, path);
});
