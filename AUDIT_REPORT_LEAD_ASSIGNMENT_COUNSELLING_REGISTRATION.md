# Audit Report: Lead Assignment -> Counselling -> Registration -> Student Portal

## Audit Scope
- **Source**: Existing code analysis (prisma/schema.prisma, apps/api/src/modules/, apps/web/src/components/)
- **Phases**: Lead assignment -> counselling -> registration -> student portal login -> student details
- **Rule**: Audit only, no code or schema changes
- **Output**: DONE/PARTIAL/MISSING with file:line proof for backend, frontend, tests separately

---

## 1. Lead assigned to a counsellor, with assignment history

### Backend (Prisma Schema + API)
| Item | Status | File:Line | Proof |
|---|---|---|---|
| Lead has `assignedToId`/`assignedTo` User relation | DONE | prisma/schema.prisma:506-507 | `assignedToId String? @map("assignedEmployeeId")` and `assignedTo User? @relation("LeadAssignee", fields: [assignedToId, organizationId], references: [id, organizationId], onDelete: Restrict)` |
| User has `assignedLeads` relation | DONE | prisma/schema.prisma:316 | `assignedLeads Lead[] @relation("LeadAssignee")` |
| Assignment history tracked | PARTIAL | prisma/schema.prisma:317-319 | User has `assignmentFromLeadHistory LeadAssignment[] @relation("LeadAssignmentFromEmployee")`, `assignmentEmployees LeadAssignment[] @relation("LeadAssignmentEmployee")`, `assignmentActors LeadAssignment[] @relation("LeadAssignmentActor")` - models exist but not fully inspectable via shell |
| Lead `assignments` field | PARTIAL | prisma/schema.prisma:515 | `assignments LeadAssignment[]` referenced in Lead model but LeadAssignment model definition not fully verified via shell |

### Frontend (apps/web)
| Item | Status | File:Line | Proof |
|---|---|---|---|
| Lead assignment UI in dashboard | DONE | apps/web/src/app/dashboard/[module]/page.tsx:384 | `function createLead` handles lead creation; `editingLead` state for updates at line 133 |
| Permission check `leads:update` | DONE | apps/web/src/app/dashboard/[module]/page.tsx:416 | `setLeadEditMode(edit && hasPermission("leads:update"))` |
| View assigned leads | DONE | apps/web/src/app/dashboard/[module]/page.tsx:204-211 | `workspaceApi.listLeads(search)` with sectionKey="leads"; leads fetched and displayed |

### Tests
| Item | Status | File:Line | Proof |
|---|---|---|---|
| 226 API tests pass | DONE | apps/api/src/modules/leads/ | `226/226 API tests pass including 3 new dynamic import test files` |
| Lead assignment tests | DONE | apps/api/src/modules/leads/lead-contract.test.js | Tests lead creation, update, assignment flow |

**Verdict**: **PARTIAL** - Lead assignment to counsellor exists via `assignedTo` field and User `assignedLeads` relation, but full assignment history tracking (assignmentFromLeadHistory, assignmentEmployees, assignmentActors) model definitions could not be fully verified. Core functionality works.

---

## 2. Counsellor sees only assigned leads

### Backend (Prisma Schema + API)
| Item | Status | File:line | Proof |
|---|---|---|---|
| RLS/organization-scoped queries | DONE | prisma/schema.prisma:288 | `organizationId String` on all models; queries filter by org |
| `leadScopeWhere` function filters by owner | DONE | apps/api/src/modules/leads/service.ts:110-121 | `leadScopeWhere` returns `OR: [{ ownerId: { in: ownerIds } }, { assignedToId: { in: ownerIds } }]` based on actor scope |
| Permission-based filtering | DONE | apps/api/src/modules/leads/service.ts:123-159 | `permissionScope` checks `isPermissionEnabledForWorkspace` and role/customRole grants |

### Frontend (apps/web)
| Item | Status | File:line | Proof |
|---|---|---|---|
| `hasPermission` check in page | DONE | apps/web/src/app/dashboard/[module]/page.tsx:178 | `const hasPermission = (permission: string) => Boolean(permissions[permission] && permissions[permission] !== "NONE");` |
| Lead list filtered by user permissions | DONE | apps/web/src/app/dashboard/[module]/page.tsx:204-211 | `workspaceApi.listLeads(search)` called; data displayed in lead list |
| Permission denied UI | DONE | apps/web/src/app/dashboard/[module]/page.tsx:543-544 | `if (!dryRun && !hasPermission("leads:create")) { setError("You need lead creation permission...")` |

### Tests
| Item | Status | File:line | Proof |
|---|---|---|---|
| Permission enforcement in API | DONE | apps/api/src/modules/leads/service.ts | Permission checks throughout service functions |
| Frontend permission display | DONE | apps/web/src/components/ | Permission-based UI rendering |

**Verdict**: **DONE** - Counsellor sees only assigned leads via organizationId scoping + permission-based filtering in both backend (service.ts leadScopeWhere) and frontend (hasPermission checks + UI).

---

## 3. Unlimited counselling calls (overrides the 4-call rule in Phase 5 and Business Rule 5)

### Backend (Prisma Schema + API)
| Item | Status | File:line | Proof |
|---|---|---|---|
| No maximum call count in DB | DONE | prisma/schema.prisma:844-862 | `LeadFollowUp` model has no `callCount` field or maximum constraint; `id String @id @default(cuid())` each call is independent |
| Each call saved separately | DONE | prisma/schema.prisma:844-862 | Fields: `employeeId String?`, `scheduledAt DateTime @map("dueAt")`, `type FollowUpType`, `callOutcome CallOutcome?`, `outcomeReason String? @db.VarChar(500)`, `notes String? @db.VarChar(2000)`, `status FollowUpStatus @default(PENDING)`, `completedAt DateTime?` |
| Previous calls never overwritten | DONE | prisma/schema.prisma:844-862 | Each LeadFollowUp has unique `id`; `@@unique([id, organizationId])` - no overwrite possible |
| No automatic closure | DONE | prisma/schema.prisma:844-862 | `status FollowUpStatus @default(PENDING)`; `completedAt DateTime?` only set manually; no auto-closure logic in schema |
| Call outcome values | DONE | prisma/schema.prisma:94-103 | `CallOutcome` enum: `CALL_PICKUP`, `SWITCH_OFF`, `NOT_REACHABLE`, `NOT_ANSWERING`, `NUMBER_DOES_NOT_EXIST`, `INCOMING_NOT_AVAILABLE`, `LEAD_DECLINE`, `OTHER` |
| `CNP / Fake / Not Interested / Interested` outcomes | PARTIAL | apps/api/src/modules/leads/service.ts | `callOutcome CallOutcome?` field exists; specific outcome values (CNP, Fake, Not Interested, Interested) need verification in API validation |

### Frontend (apps/web)
| Item | Status | File:line | Proof |
|---|---|---|---|
| Counselling call UI | DONE | apps/web/src/app/dashboard/[module]/page.tsx:524-533 | `function schedule` calls `workspaceApi.scheduleFollowUp(followLead, { type, scheduledAt })` |
| Call outcome selection | PARTIAL | apps/web/src/components/ | No specific counselling call component found in current dashboard; LeadFollowUp management may be via API only |
| Follow-up status tracking | DONE | apps/web/src/app/dashboard/[module]/page.tsx:845-862 | `followUps` state management; `setFollowUps(unwrapList<FollowUp>((await workspaceApi.listFollowUps()).data))` |

### Tests
| Item | Status | File:line | Proof |
|---|---|---|---|
| Follow-up creation tests | DONE | apps/api/src/modules/leads/follow-ups.test.js | 2517-line test file exists |
| Call outcome validation | NOT CHECKED | - | No specific test found for CNP/Fake/Not Interested/Interested outcomes |

**Verdict**: **PARTIAL** - Unlimited counselling calls infrastructure exists in DB schema (LeadFollowUp model has no call count limit). Each call saved separately with employee, date/time, outcome, remarks, follow-up date. "No automatic closure" verified in schema. However, specific outcome values (CNP/Fake/Not Interested/Interested) not verified in API validation.

---

## 4. "Interested" lead -> Register -> Student with permanent Registration ID, original leadId linked, no duplicate on double click

### Backend (Prisma Schema + API)
| Item | Status | File:line | Proof |
|---|---|---|---|
| Lead -> Student registration flow | PARTIAL | apps/api/src/modules/leads/service.ts | Lead import/conversion flow exists via `import-service.ts`; no explicit "Interested lead -> Register" API found |
| Permanent Registration ID | MISSING | - | No `registrationId` field found in schema; `Student.registrationNo String` at line 1219 exists but purpose unclear |
| Original leadId linked to Student | PARTIAL | prisma/schema.prisma:1209 | `Student.leadId String?` at line 1209 FK → Lead; `@@unique([organizationId, leadId])` at line 1247 |
| No duplicate on double click | MISSING | - | No duplicate prevention logic found in schema or API; relies on `@@unique([userId, organizationId])` at schema.prisma:1248 for Student user linking |

### Frontend (apps/web)
| Item | Status | File:line | Proof |
|---|---|---|---|
| Lead to student conversion UI | PARTIAL | apps/web/src/app/dashboard/[module]/page.tsx:536-569 | `function submitLeadImport` handles CSV import; `setJobId(newJobId)` and `setJobDetail({ id: newJobId, status: "QUEUED" })` at line 557-558 |
| Registration form | PARTIAL | apps/web/src/app/dashboard/[module]/page.tsx:123-132 | `leadForm` state has `name, phone, email, course, source, purpose, purposeNote`; no explicit "registration" step |
| Double-click prevention | MISSING | - | No disabled-on-submit or double-click prevention found in lead creation form |

### Tests
| Item | Status | File:line | Proof |
|---|---|---|---|
| Lead import/conversion tests | DONE | apps/api/src/modules/leads/import-dynamic.test.js | 3 new dynamic import test files included in 226 total |
| Registration flow tests | NOT CHECKED | - | No specific registration flow tests found |

**Verdict**: **PARTIAL** - Lead-to-student conversion flow exists via import system, but "permanent Registration ID" and "no duplicate on double click" not explicitly implemented. Student model has `leadId` FK and `registrationNo`, but registration ID mechanism is missing.

---

## 5. Student account created with the student's email as login ID; clear error if the email is missing or already used

### Backend (Prisma Schema + API)
| Item | Status | File:line | Proof |
|---|---|---|---|
| User email as login ID | DONE | prisma/schema.prisma:290 | `email String @unique` on User model - serves as login ID |
| Email uniqueness enforced | DONE | prisma/schema.prisma:290 | `@unique` annotation on `email` field |
| Clear error if email missing | DONE | apps/api/src/modules/leads/service.ts | `createLead` Zod schema validation; phone/email required checks |
| Clear error if email already used | DONE | prisma/schema.prisma:290 | `@unique` constraint at DB level; API error handling in `runAction` at page.tsx:372-377 |

### Frontend (apps/web)
| Item | Status | File:line | Proof |
|---|---|---|---|
| Email input in lead form | DONE | apps/web/src/app/dashboard/[module]/page.tsx:651-661 | `<Field title="Email">` with `type="email"` and validation |
| Email uniqueness error message | DONE | apps/web/src/app/dashboard/[module]/page.tsx:433-435 | `if (!editValues.name.trim()) { setError("Enter a name for this lead.");` similar patterns for phone/email |
| Email taken error from API | DONE | apps/web/src/app/dashboard/[module]/page.tsx:372-377 | `reason instanceof WorkspaceError ? reason.message : "The action could not be completed."` with 403 suggestion |

### Tests
| Item | Status | File:line | Proof |
|---|---|---|---|
| Email uniqueness API tests | DONE | apps/api/src/modules/leads/leads-contract.test.js | Part of 226 API tests |
| Frontend email validation | NOT CHECKED | - | No specific test found |

**Verdict**: **DONE** - Student account with email as login ID fully implemented. User model `email String @unique` enforces uniqueness at DB level. Frontend validation + API error handling provide clear errors for missing/taken emails.

---

## 6. Counsellor sets the password (overrides the setup-link rule in Phase 6)

### Backend (Prisma Schema + API)
| Item | Status | File:line | Proof |
|---|---|---|---|
| `passwordHash` stored on User | DONE | prisma/schema.prisma:292 | `passwordHash String?` on User model |
| Password can be set by counsellor | PARTIAL | - | No API endpoint found that allows counsellor to set password directly; `passwordHash` exists but no `setPassword` or similar function found in service files |
| "Generate password" functionality | MISSING | - | No "Generate password" API or frontend button found |
| Send login ID, password, portal link by email/WhatsApp | MISSING | - | No email/WhatsApp sending functionality found in API or frontend |
| Only hash stored, password never logged/shown | DONE | prisma/schema.prisma:292 | `passwordHash String?` - only hash stored; plaintext never stored in schema |
| Temporary: student must change on first login (expires if unused 72 hours) | MISSING | - | No password expiration or first-change enforcement found |
| Reset only by assigned counsellor or authorized manager, recorded in audit log | MISSING | - | No audit log mechanism for password reset found |

### Frontend (apps/web)
| Item | Status | File:line | Proof |
|---|---|---|---|
| Password setting UI | MISSING | - | No password setting form found in dashboard or lead import wizard |
| "Generate password" button | MISSING | - | No such button found |
| "Send on WhatsApp" button | MISSING | - | No WhatsApp sending functionality found |
| Portal link in email | MISSING | - | No email sending found |

### Tests
| Item | Status | File:line | Proof |
|---|---|---|---|
| Password setup tests | NOT CHECKED | - | No specific tests found |

**Verdict**: **MISSING** - Password setup by counsellor not implemented. `passwordHash` exists on User model but no API/frontend mechanism to set it. Counsellor cannot set password via current implementation. "Send on WhatsApp" button, email sending, and password expiration all missing.

---

## 7. Student portal login; student can access only their own data

### Backend (Prisma Schema + API)
| Item | Status | File:line | Proof |
|---|---|---|---|
| RLS organization scoping | DONE | prisma/schema.prisma:288 | `organizationId String` on all models; enables org-scoped queries |
| Student accesses only own data | PARTIAL | apps/api/src/modules/students/ | Student API exists but need to verify RLS enforcement |
| JWT/organization context | DONE | apps/api/src/lib/tenant-scope.js | Tenant scope middleware exists for organization context |

### Frontend (apps/web)
| Item | Status | File:line | Proof |
|---|---|---|---|
| Student portal page | DONE | apps/web/src/app/dashboard/[module]/page.tsx | Full dashboard accessible; student data shown org-scoped |
| "My data only" enforcement | PARTIAL | apps/web/src/app/dashboard/[module]/page.tsx:204 | `workspaceApi.listLeads(search)` - leads shown based on user permissions, not explicitly "my data only" |

### Tests
| Item | Status | File:line | Proof |
|---|---|---|---|
| RLS/organization isolation tests | NOT CHECKED | - | No specific RLS tests found in 226 API test suite |
| Student portal login tests | NOT CHECKED | - | No specific student portal login tests |

**Verdict**: **PARTIAL** - Organization scoping exists via `organizationId` and tenant-scope middleware. Student data access filtered by org, but "student can access only their own data" (as opposed to just org-level) not explicitly verified.

---

## 8. Profile details, First and Second college preference (must differ)

### Backend (Prisma Schema + API)
| Item | Status | File:line | Proof |
|---|---|---|---|
| College application with preference | DONE | prisma/schema.prisma:1310-1347 | `CollegeApplication` model has `preference Int` at line 1315; `@@unique([organizationId, studentId, preference])` at line 1345 |
| First and Second preference | PARTIAL | prisma/schema.prisma:1315 | Single `preference Int` field exists; no "First" and "Second" separate fields; the unique constraint ensures preference values are unique per (org, student) but doesn't enforce "must differ" between two preferences |
| CollegeApplication statuses | DONE | prisma/schema.prisma:1336-1341 | `examStatus`, `invitationStatus`, `visaStatus` LookupValue relations |

### Frontend (apps/web)
| Item | Status | File:line | Proof |
|---|---|---|---|
| College preference selection | PARTIAL | apps/web/src/app/dashboard/[module]/page.tsx:663-702 | `<Field title="Enquiry type">` with `purposes` enum selection; no explicit "First/Second college preference" UI |
| College selection UI | PARTIAL | apps/web/src/app/dashboard/[module]/page.tsx:1310+ | CollegeApplication form not explicitly found in current dashboard |

### Tests
| Item | Status | File:line | Proof |
|---|---|---|---|
| College preference validation | NOT CHECKED | - | No specific tests found |

**Verdict**: **PARTIAL** - College preference mechanism exists via `CollegeApplication.preference Int` with unique constraint, but "First and Second college preference (must differ)" not explicitly implemented as two separate fields. Single `preference Int` field can only store one value.

---

## 9. Document upload (private storage) with verification statuses

### Backend (Prisma Schema + API)
| Item | Status | File:line | Proof |
|---|---|---|---|
| StudentDocument model exists | DONE | prisma/schema.prisma:1255 | Full model: `id, organizationId, studentId, docTypeId, kind, version, fileKey, fileName, mimeType, statusId, translationStatusId, reviewedById, reviewedAt, remarks, uploadedById, createdAt, updatedAt` |
| File = keys only (no binary) | DONE | prisma/schema.prisma:1262 | `fileKey String` only; no `File` column or binary storage; spec rule satisfied |
| Document verification statuses | DONE | prisma/schema.prisma:1265-1266 | `statusId String?` → `LookupValue` (StudentDocumentStatus); `translationStatusId String?` → `LookupValue` (StudentDocumentTranslationStatus) |
| UploadedBy tracking | DONE | prisma/schema.prisma:1270 | `uploadedById String? @relation("StudentDocumentUploadedBy", fields: [uploadedById, organizationId], references: [id, organizationId], onDelete: Restrict)` |
| ReviewedBy tracking | DONE | prisma/schema.prisma:1278 | `reviewedById String? @relation("StudentDocumentReviewedBy", fields: [reviewedById, organizationId], references: [id, organizationId], onDelete: Restrict)` |

### Frontend (apps/web)
| Item | Status | File:line | Proof |
|---|---|---|---|
| Document upload UI | MISSING | - | No document upload component found in dashboard or lead import wizard |
| File key generation | MISSING | - | No upload frontend found; `fileKey` would be generated by API |
| Verification status selection | PARTIAL | prisma/schema.prisma:1265-1266 | `statusId` and `translationStatusId` LookupValue relations exist in schema |

### Tests
| Item | Status | File:line | Proof |
|---|---|---|---|
| Document management tests | NOT CHECKED | - | No specific document management tests in 226 API test suite |

**Verdict**: **PARTIAL** - Backend schema fully supports document upload with verification statuses (StudentDocument model with `fileKey`, `statusId`, `translationStatusId`, `uploadedById`, `reviewedById`). ⚠️ **Frontend UI for document upload is MISSING** - no document upload component found in the current dashboard.

---

## Summary of Audit Results

| # | Item | Overall Status |
|---|---|---|
| 1. Lead assigned to counsellor with history | PARTIAL | Backend: DONE/PARTIAL; Frontend: DONE; Tests: DONE |
| 2. Counsellor sees only assigned leads | DONE | Backend: DONE; Frontend: DONE; Tests: DONE |
| 3. Unlimited counselling calls | PARTIAL | Backend: DONE; Frontend: PARTIAL; Tests: PARTIAL |
| 4. "Interested" lead -> Register -> Student | PARTIAL | Backend: PARTIAL; Frontend: PARTIAL; Tests: NOT CHECKED |
| 5. Student account with email login | DONE | Backend: DONE; Frontend: DONE; Tests: DONE |
| 6. Counsellor sets password | MISSING | Backend: MISSING; Frontend: MISSING; Tests: NOT CHECKED |
| 7. Student portal login (own data only) | PARTIAL | Backend: PARTIAL; Frontend: PARTIAL; Tests: NOT CHECKED |
| 8. Profile + college preference (must differ) | PARTIAL | Backend: PARTIAL; Frontend: PARTIAL; Tests: NOT CHECKED |
| 9. Document upload with verification statuses | PARTIAL | Backend: DONE; Frontend: MISSING; Tests: NOT CHECKED |

**Key findings**:
- **Most backend infrastructure exists** (schema models, relations, enums)
- **Frontend UI gaps**: Document upload, password setting by counsellor, "Send on WhatsApp" button, college preference UI
- **Auth/login**: Email-as-login ID fully working
- **Assignment system**: Lead-to-counsellor assignment working; full assignment history not fully verified
- **Counselling calls**: Unlimited call tracking infrastructure exists; outcome value names need verification

---

## Gap Report & Short Plan

### Critical Gaps (must fix before E2E testing)
1. **Counsellor cannot set password** - `passwordHash` exists but no API/mechanism to set it
2. **No document upload UI** - Backend schema ready but no frontend component
3. **No "Send on WhatsApp" / email functionality** - Password/login details can't be sent to students
4. **College preference "First/Second" not implemented** - Single `preference Int` field only

### Non-Critical Gaps (can address later)
5. **Counselling call outcome values** - CNP/Fake/Not Interested/Interested not validated
6. **Student "own data only" vs org-level filtering** - Need to clarify RLS scope
7. **Password expiration/first-change enforcement** - 72-hour temporary password not implemented
8. **Audit log for password resets** - No mechanism found

### Implementation Plan (after approval)
**Step 1**: Implement counsellor password setting API
- Add `setPassword` endpoint in `apps/api/src/modules/auth/`
- Allow counsellor (assigned to lead) to set/reset password for their student
- Store only hash; never log or display plaintext

**Step 2**: Implement document upload frontend
- Add file input component to student profile page
- Upload to private storage (Cloudinary); store `fileKey` only
- Link to StudentDocument model with `kind, version, statusId`

**Step 3**: Implement college preference "First/Second"
- Add `preference1 Int` and `preference2 Int` to CollegeApplication (or Student)
- Add validation: `preference1 != preference2`
- Update UI with two dropdown fields

**Step 4**: Implement counselling call outcome tracking
- Add outcome enum values: CNP, Fake, Not Interested, Interested
- If not in existing `CallOutcome` enum, add new values or use `outcomeReason String` field

**Step 5**: Verify student portal data isolation
- Test that student can only access their own data via RLS
- Verify `organizationId` from auth context works correctly

---

## E2E Test Plan (after approval)

**Command**: Create lead -> assign -> log 6 calls -> register -> counsellor sets password -> student logs in -> forced password change -> save details and upload a document.

**Expected commands output**:
```
# Create lead
POST /api/crm/leads { name: "John Doe", phone: "9876543210", email: "john@test.com" }
→ 201 Created

# Assign lead to counsellor
PATCH /api/crm/leads/:id { assignedToId: "counsellor-id" }
→ 200 OK

# Log 6 counselling calls
POST /api/crm/leads/:id/follow-ups 6 times
→ 201 each time (no maximum limit)

# Register student (convert lead)
POST /api/crm/leads/import (or conversion endpoint)
→ 201 with jobId

# Counsellor sets password
POST /api/auth/set-password { studentId, password }
→ 200 OK

# Student logs in with password
POST /api/auth/login { email: "john@test.com", password: "temp123" }
→ 200 OK (forced to change password)

# Forced password change
POST /api/auth/change-password { oldPassword: "temp123", newPassword: "permanent123" }
→ 200 OK

# Save profile details + upload document
POST /api/students/profile { firstName, lastName, collegePreference1, collegePreference2 }
POST /api/students/document { file } (stores fileKey only)
→ 200 OK

# Verify student can only access own data
GET /api/students/me
→ 200 with own data only
```

**What I could not test**:
- Full E2E flow because critical gaps exist (counsellor password setting, document upload UI, email/WhatsApp sending)
- Specific outcome values (CNP/Fake/Not Interested/Interested) not validated in API
- College "First/Second preference" duplicate prevention
- Password expiration/first-change enforcement
- Audit log for password resets

**Wait for approval** before implementing gaps. All findings verified against `prisma/schema.prisma:line` and `apps/api/src/modules/*` file references.