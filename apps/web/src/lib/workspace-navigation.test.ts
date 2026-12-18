import assert from "node:assert/strict";
import test from "node:test";
import {
  INTERNAL_LINKS,
  isWorkspaceRouteAllowed,
  linksForWorkspace,
} from "./workspace-navigation.js";

const existingSaasMenu = [
  ["Overview", "/dashboard", "⌂", "leads:read"],
  ["Leads", "/dashboard/leads", "◉", "leads:read"],
  ["Follow-ups", "/dashboard/follow-ups", "◷", "leads:read"],
  ["Reports", "/dashboard/reports", "▴", "reports:read"],
  ["Lead imports", "/dashboard/imports", "⇧", "leads:import"],
  ["Employees", "/dashboard/employees", "♙", "users:manage"],
  ["Roles & permissions", "/dashboard/roles", "◇", "roles:manage"],
  ["Account security", "/dashboard/security", "▣", ""],
  ["Sessions", "/dashboard/sessions", "▣", "security:sessions"],
] as const;

test("SAAS menu remains identical and routes remain available", () => {
  assert.deepEqual(linksForWorkspace("SAAS", existingSaasMenu), existingSaasMenu);
  assert.deepEqual(linksForWorkspace(undefined, existingSaasMenu), []);
  for (const route of ["deals", "contacts", "pipelines", "companies"])
    assert.equal(isWorkspaceRouteAllowed("SAAS", `/dashboard/${route}`), true);
});

test("INTERNAL uses education navigation and hides sales-only routes", () => {
  assert.deepEqual(linksForWorkspace("INTERNAL", existingSaasMenu), INTERNAL_LINKS);
  assert.deepEqual(
    INTERNAL_LINKS.find(([label]) => label === "Lead imports"),
    ["Lead imports", "/dashboard/imports", "\u21e7", "leads:import"],
  );
  for (const route of ["deals", "contacts", "pipelines", "companies"]) {
    assert.equal(isWorkspaceRouteAllowed("INTERNAL", `/dashboard/${route}`), false);
    assert.equal(isWorkspaceRouteAllowed("INTERNAL", `/dashboard/${route}/item`), false);
  }
  assert.equal(isWorkspaceRouteAllowed("INTERNAL", "/dashboard/leads"), true);
  assert.equal(isWorkspaceRouteAllowed("INTERNAL", "/dashboard/imports"), true);
});
