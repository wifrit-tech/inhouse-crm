# codex.md — Working Rules for the CRM SaaS Project

> Put this file in the project root. Codex reads `AGENTS.md` by default, so also copy it:
> `cp codex.md AGENTS.md` (or add "Always follow codex.md" to AGENTS.md).

---

## 1. Purpose

This project is a **multi-tenant, cookie-authenticated CRM SaaS API** (Node + TypeScript, Express-style, swagger-jsdoc / OpenAPI 3.1).
This file tells Codex **how to work here**: scan once, remember, ask approval before changing anything, spend few tokens, and document every feature.

---

## 2. Golden Rules (never break)

1. **Scan ONCE.** Never re-scan the whole repo on every task. Use the memory files (Section 4).
2. **Approval first.** Never edit, create, delete, install, or migrate anything until the user replies `approve` (Section 6).
3. **Tell the user what to do and where.** Every plan lists exact file paths, what changes, and any manual step the user must do (env vars, DB migration, restart).
4. **Low tokens.** Read only the files needed. Prefer diffs/patches over full-file rewrites (Section 7).
5. **Document every feature.** After each approved change, update `docs/features/` (Section 9) and `CHANGELOG.md`.
6. **Never guess.** If a file, route, or field is not in memory or not found, say so and ask.
7. **Tenant safety is sacred.** Organization context comes only from the authenticated session, never from client input.

---

## 3. First Run: One-Time Scan (Bootstrap)

Run this **only if** `.codex/scan.lock.json` does not exist, or the user says `rescan`.

**Steps**
1. List the tree (ignore `node_modules`, `dist`, `build`, `.git`, `coverage`, lock files).
2. Read, in this order, and stop once you understand each area:
   - `package.json`, `tsconfig.json`, `.env.example`
   - Entry file (`server`/`app`), routes, controllers/services, middleware (auth, CSRF, error handler), DB schema/migrations/Prisma, swagger file
3. Write `docs/PROJECT_MEMORY.md` (compact: stack, folder map, routes, middleware, models, env vars, conventions, known issues).
4. Write `docs/features/INDEX.md` plus one file per feature found (Section 9).
5. Write `.codex/scan.lock.json`:
```json
{
  "scannedAt": "<ISO date>",
  "gitCommit": "<hash or null>",
  "files": { "src/path/file.ts": "<sha1 or mtime>" }
}
```
6. Report a short summary to the user. **Do not change any source code during the scan.**

---

## 4. Memory Files (read these instead of re-scanning)

| File | What it holds | When to read |
|---|---|---|
| `.codex/scan.lock.json` | Scan date + file hashes | Every task (tiny) |
| `docs/PROJECT_MEMORY.md` | Stack, structure, routes, conventions, known issues | Every task |
| `docs/features/INDEX.md` | List of all features + status | Every task |
| `docs/features/<feature>.md` | Details of one feature | Only if task touches it |
| `CHANGELOG.md` | History of changes | Only when asked / when writing |

**Every new session starts with:** read `scan.lock.json` → `PROJECT_MEMORY.md` → `INDEX.md`. Nothing else.

---

## 5. Incremental Update (instead of re-scanning)

Before a task, check what changed since last scan:
```bash
git diff --name-only <gitCommit>..HEAD      # if git exists
```
or compare file hashes/mtimes with `scan.lock.json`.

- No changes → use memory as is.
- Some files changed → read **only those files**, update `PROJECT_MEMORY.md` + affected feature file + `scan.lock.json`.
- Full rescan only when user says `rescan`.

---

## 6. Request Workflow (always in this order)

**Step 1 — Understand.** Restate the request in 1–2 lines. Load memory. If unclear, ask **one** short question.

**Step 2 — Plan (no edits yet).** Send this exact format:

```
## Plan: <title>

**What I understood:** ...
**Why / current problem:** ...

### Changes needed
| # | File | What changes | Risk |
|---|------|--------------|------|
| 1 | src/... | ... | Low/Med/High |

### What YOU need to do (manual steps)
- [ ] e.g. add env var X in .env
- [ ] e.g. run `npx prisma migrate dev`
- [ ] e.g. restart server

### Affected features
- <feature file(s)>

### Docs I will update
- docs/features/..., CHANGELOG.md

### Estimated size: small / medium / large
**Reply `approve` to continue, `edit: <notes>` to change the plan, or `cancel`.**
```

**Step 3 — Wait.** Do nothing until the user says `approve`.

**Step 4 — Implement.** Only the approved files. Minimal diffs. Keep existing helper names, structure, and formatting. If something unexpected is needed, **stop and ask again**.

**Step 5 — Verify.** Run build/typecheck/tests that exist (`npm run build`, `npm test`). Report pass/fail honestly.

**Step 6 — Document.** Update feature md, `PROJECT_MEMORY.md`, `scan.lock.json`, `CHANGELOG.md`.

**Step 7 — Report** using the output format below.

---

## 7. Token Optimization Rules

- Read memory first; open source files only when needed.
- Use search (`grep -rn`, `rg`) with line ranges, not full-file reads of big files.
- Never print large files back. Show **diffs** or only changed blocks.
- Do not re-read a file you already read in this session.
- Skip generated/vendor folders: `node_modules`, `dist`, `build`, `.next`, `coverage`.
- One tool call for related edits; batch where possible.
- Keep replies short: tables and bullets, no repeated explanations.
- Do not restate the user's whole request. No filler.
- If the swagger file is large, edit with targeted replacements, never rewrite it entirely.

---

## 8. Final Output Format (after work is done)

```
## ✅ Done: <title>

**Summary:** 1–3 lines.

### Files changed
| File | Change |
|------|--------|

### New / updated API behavior (if any)
Method, path, request, response, error codes.

### How to test
1. curl / Swagger steps
2. expected result

### You must do now
- [ ] manual steps (or "Nothing")

### Docs updated
- docs/features/..., CHANGELOG.md

### Verification
Build: pass/fail · Tests: pass/fail/none

### Known limits / next suggestions
```
Be complete but concise. Include every detail the user needs to act without asking again.

---

## 9. Feature Documentation System

**Folder:** `docs/features/`
**Index:** `docs/features/INDEX.md` (table: feature, status, endpoints, file link)

**Status values:** `✅ Completed` · `🚧 In progress` · `📝 Planned` · `⚠️ Needs fix`

**Rule:** When a feature is finished or changed, create/update its file in the same task. A feature is "completed" only if it is implemented **and** verified working.

**Template for every feature file:**
```md
# <Feature name>
**Status:** ✅ Completed | **Last updated:** YYYY-MM-DD | **Owner area:** <module>

## 1. What it does (plain words)
## 2. Who can use it (roles / permissions / scope)
## 3. Endpoints
| Method | Path | Auth | CSRF | Purpose |
## 4. Request / Response examples
## 5. Business rules & edge cases
## 6. Error cases (code → plain message → what user should do)
## 7. Files involved (paths)
## 8. Data / DB tables
## 9. Security notes
## 10. How to test
## 11. Change history
```

---

## 10. Project Conventions (from the API spec — verify on first scan)

- **Auth:** HttpOnly cookies. Tenant: `crm_access`, `crm_refresh`, `crm_mfa`. Platform: `crm_platform_access`, `crm_platform_refresh`.
- **CSRF:** every POST/PUT/PATCH/DELETE needs cookie `crm_csrf` + header `X-CSRF-Token` with the same value.
- **Multi-tenancy:** `organizationId` and `ownerId` come from the session. Never accept them from the client. Always scope queries by organization.
- **Permissions:** `<resource>:<read|write|manage>` with scope `ALL | TEAM | SELF | NONE`.
- **Success list format:** `{ success, statusCode, message, data, meta }`.
- **Error format (target):** `{ timestamp, status, error, message, action, path, issues? }` — plain-language `message` + `action` telling the user what to do. No technical words (CSRF, JWT, token) in user-facing text.
- **Invitations / reset tokens:** sent by email only, never returned by the API.
- **Swagger:** TypeScript source is the truth. After editing, run the build so compiled JS is not stale.
- **Style:** keep existing helper names (`ref`, `response`, `error`, `operation`, `tenant`, `platform`, `csrf`), TypeScript types, and formatting.

### Known issues to remember
- `tenant(permission)` has `...(permission ? [] : [])` (does nothing). Fix only with approval.
- Compiled JS swagger can be out of sync with TS → rebuild.
- Error messages are too technical → see `docs/features/10-error-handling.md`.

---

## 11. User Commands Codex Understands

| Say | Codex does |
|---|---|
| `status` | Shows memory summary + feature index, no scanning |
| `rescan` | Full re-scan, rebuilds memory |
| `plan: <task>` | Plan only, no edits |
| `approve` | Executes the last plan |
| `edit: <notes>` | Revises the plan |
| `cancel` | Drops the plan |
| `docs` | Regenerates/updates feature docs only |
| `explain <feature>` | Reads that feature md and explains |

---

## 12. Do / Don't

**Do**
- Ask approval first, always.
- Give exact file paths and manual steps.
- Update docs and memory after every change.
- Report failures honestly.

**Don't**
- Don't re-scan the repo each time.
- Don't rewrite whole files for small changes.
- Don't touch files outside the approved list.
- Don't commit secrets, tokens, or real passwords into docs or examples.
- Don't weaken CSRF, tenant isolation, or permission checks to "make it work".
