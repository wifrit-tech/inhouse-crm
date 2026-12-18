import assert from "node:assert/strict";
import test from "node:test";
import { openApiDocument } from "./config/swagger.js";

test("OpenAPI document includes the public core endpoint definitions", () => {
  const document = openApiDocument as { openapi?: string; paths?: Record<string, unknown> };
  assert.equal(typeof document.openapi, "string");
  for (const path of ["/api/health", "/api/csrf"])
    assert.ok(document.paths && path in document.paths, `missing ${path}`);
});

test("OpenAPI document describes the Foundation college APIs", () => {
  const document = openApiDocument as { paths?: Record<string, Record<string, unknown>> };
  for (const path of [
    "/api/organization/colleges",
    "/api/organization/colleges/{id}",
    "/api/organization/colleges/{id}/deactivate",
    "/api/organization/colleges/{id}/employees",
    "/api/organization/colleges/{id}/employees/{employeeId}",
  ]) assert.ok(document.paths && path in document.paths, `missing ${path}`);
  assert.equal(document.paths?.["/api/organization/colleges/{id}"]?.delete, undefined);
});
