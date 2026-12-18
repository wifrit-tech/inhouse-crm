import assert from "node:assert/strict";
import test from "node:test";
import express, { type Request } from "express";
import type { AuthRequest } from "./require-auth.js";
import { requireModule } from "./require-module.js";
import { WORKSPACE_MODULES } from "../lib/workspace-modules.js";

const verifiedOrganizationId = "org-from-verified-auth";
const authenticatedTestRoute = (workspaceType: string | null) =>
  (req: Request, _res: express.Response, next: express.NextFunction) => {
    (req as AuthRequest).auth = {
      userId: "test-user",
      organizationId: verifiedOrganizationId,
      role: "CRM_ORGANIZATION_ADMIN",
      sessionId: "test-session",
    };
    (req as AuthRequest).workspaceType = workspaceType ?? undefined;
    next();
  };

const makeApp = (workspaceType: string | null) => {
  const app = express();
  app.use(express.json());
  app.post(
    "/test-only/:organizationId/study-abroad",
    authenticatedTestRoute(workspaceType),
    requireModule("study_abroad"),
    (_req, res) => res.sendStatus(204),
  );
  app.post(
    "/test-only/no-auth",
    requireModule("study_abroad"),
    (_req, res) => res.sendStatus(204),
  );
  app.post(
    "/test-only/platform-auth",
    (req, _res, next) => {
      (req as Request & { platformAuth?: { tokenType: "PLATFORM_ADMIN" } }).platformAuth = {
        tokenType: "PLATFORM_ADMIN",
      };
      next();
    },
    requireModule("study_abroad"),
    (_req, res) => res.sendStatus(204),
  );
  return app;
};

const withServer = async (
  app: express.Express,
  callback: (url: string) => Promise<void>,
) => {
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
};

test("workspace module map contains the configured module names", () => {
  assert.deepEqual(WORKSPACE_MODULES, {
    SAAS: ["crm", "lms"],
    INTERNAL: ["crm", "lms", "study_abroad"],
  });
});

test("study_abroad guard uses verified auth context, not spoofed organization IDs", async () => {
  await withServer(makeApp("INTERNAL"), async (url) => {
    const response = await fetch(`${url}/test-only/org-from-path/study-abroad`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-organization-id": "org-from-header",
      },
      body: JSON.stringify({ organizationId: "org-from-body" }),
    });
    assert.equal(response.status, 204);
  });
});

test("study_abroad guard denies SAAS, missing, and unknown workspace types", async () => {
  for (const workspaceType of ["SAAS", null, "UNKNOWN"]) {
    await withServer(makeApp(workspaceType), async (url) => {
      const response = await fetch(`${url}/test-only/org-path/study-abroad`, {
        method: "POST",
      });
      assert.equal(response.status, 404, String(workspaceType));
    });
  }
});

test("workspace guard denies requests without tenant auth, including platform auth", async () => {
  await withServer(makeApp("INTERNAL"), async (url) => {
    for (const path of ["/test-only/no-auth", "/test-only/platform-auth"]) {
      const response = await fetch(`${url}${path}`, { method: "POST" });
      assert.equal(response.status, 401);
    }
  });
});
