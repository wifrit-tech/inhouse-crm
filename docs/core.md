# Core API

## Overview
Health, CSRF bootstrap, and generated OpenAPI document endpoints.

## Features
Health check, CSRF token cookie/header bootstrap, and machine-readable API documentation.

## Endpoints

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/health` | Public | API health status |
| GET | `/api/csrf` | Public | Issue/read CSRF token |
| GET | `/api-docs.json` | Public | Retrieve OpenAPI document |

## Business rules
State-changing requests require matching CSRF cookie and header, except the explicitly exempt integration webhook path. CSRF response is marked `no-store`.

## Test coverage

| Endpoint or behavior | Test file | Status |
|---|---|---|
| OpenAPI core path definitions | `apps/api/src/core.test.ts` | Covered at document level |
| CSRF token comparison | `apps/api/src/lib/csrf.test.ts` | Covered at helper level |

HTTP responses for health, CSRF issuance, and OpenAPI delivery are not tested directly.
