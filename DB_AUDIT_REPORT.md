# Education Consultancy CRM v2 - Database Audit Report

## Audit Context
- **Source**: Education Consultancy CRM Specification v2 vs existing Prisma schema (`prisma/schema.prisma`)
- **Rule**: Database must NOT be reset; existing data preserved
- **Rule**: Phone numbers indexed, NOT unique
- **Rule**: Payment stages = REGISTRATION & REMAINING only; balance calculated; NO ledger table
- **Rule**: Files = keys only, private storage (no file columns)
- **Rule**: Wait for approval after audit before any migration

---

## 1. Reuse Analysis: Existing Tables

### ✅ User (Existing - will reuse)
- **Status**: Fully reused
- **Existing fields**: `id`, `organizationId`, `email` (unique), `name`, `passwordHash`, `role`, `customRoleId`, `status`, `managerId`, `reportees`, `leads`, `contacts`, etc.
- **Auth reuse**: `AuthToken`, `RefreshToken`, `MfaFactor`, `MfaRecoveryCode` all reuse `User` table
- **Risk**: Low - schema already supports organization-scoped users with roles

### ✅ Role (Existing - will reuse)
- **Status**: Fully reused
- **Existing enum**: `PLATFORM_SUPER_ADMIN`, `CRM_ORGANIZATION_ADMIN`, `SALES_MANAGER`, `SALES_REPRESENTATIVE`, `CRM_ANALYST`, `SUPPORT_AGENT`
- **CustomRole support**: Already exists with `CustomRole` table, `CustomRoleGrant`, org-scoped uniques (`@@unique([organizationId, code])`, `@@unique([organizationId, name])`)
- **Risk**: Low - custom role infrastructure already built

### ✅ Permission (Existing - will reuse via CustomRoleGrant)
- **Status**: Fully reused
- **Existing**: `CustomRoleGrant` table with `permission String`, `scope GrantScope` (ALL, TEAM, SELF, NONE)
- **Existing uniques**: `@@unique([customRoleId, permission])`
- **Risk**: Low - permission system already operational

### ✅ Organization (Existing - will reuse)
- **Status**: Fully reused
- **Existing**: `Organization` table with `id`, `name`, `slug`, `status`, `workspaceType`
- **Existing uniques**: `@@unique([slug])`, `@@unique([workspaceType], where: raw("\"workspaceType\" = 'INTERNAL'"))`
- **RLS**: Already has row-level security considerations via `organizationId` fields
- **Risk**: Low - core organization infrastructure mature

### ✅ Auth / Student Login (Existing User table - will reuse)
- **Status**: Fully reused
- **Existing**: `User` table handles auth with `email` unique, `passwordHash`, `status` (INVITED/ACTIVE/DISABLED)
- **Login flow**: Uses `User.email` + `passwordHash` + `AuthToken` for sessions
- **Risk**: Low - authentication already functional

---

## 2. Phase-Wise Missing Tables & Features

### Phase 1: Foundation
*Already covered by existing schema:*
- Organization (exists)
- Users & Roles (exists)
- Branches (exists)
- LookupValues (exists - DocumentKinds, PaymentStatus, etc.)

**No new tables needed for Foundation phase** - existing schema covers all.

### Phase 2: Leads
*Already covered by existing schema:*
- Lead table exists with full funnel: `lifecycleStatus`, `priority`, `source`, `purpose`, `assignedTo`, etc.
- Contact table exists
- LeadSource, LeadCampaign, LeadStatus exist

**No new tables needed for Leads phase** - existing schema covers all.

### Phase 3: Registration
#### ❌ Missing: `Registration` Table
| Field | Type | Notes |
|-------|------|-------|
| `id` | String | @id @default(uuid()) |
| `organizationId` | String | FK → Organization |
| `studentId` | String | FK → Student |
| `stage` | PaymentStage | REGISTRATION \| REMAINING |
| `registrationFee` | Decimal | @db.Decimal(12, 2) |
| `amountPaid` | Decimal | @db.Decimal(12, 2) |
| `balance` | Decimal | Calculated: `registrationFee - amountPaid` |
| `status` | PaymentStatus | PENDING \| VERIFIED \| REJECTED |
| `proofFileKey` | String | Cloudinary key only (no file column) |
| `createdAt` | DateTime | @default(now()) |
| `updatedAt` | DateTime | @updatedAt |

**RLS Requirements**:
- `organizationId` FK with composite primary key
- `@@unique([id, organizationId])`
- `@@index([organizationId])`
- `@@unique([organizationId, studentId, stage, attemptNo])` (existing pattern from Payment table)

**Existing changes needed**:
- Payment table already has `stage: PaymentStage` (REGISTRATION \| REMAINING) - ✅ no change needed
- Payment table already has `@@unique([organizationId, studentId, stage, attemptNo])` - ✅ no change needed

### Phase 4: Admission
#### ❌ Missing: `CollegeApplication` Table
*Actually exists in schema!* See `CollegeApplication` model (lines 1310-1347). Has:
- `id`, `organizationId`, `studentId`, `collegeId`, `preference`, `status`, exam/entrance fields
- `invitationStatus`, `visaStatus` trackers
- `@@unique([organizationId, studentId, collegeId])`
- `@@unique([organizationId, studentId, preference])`

**No new table needed** - exists and covers admission flow.

### Phase 5: Translation / Exam
#### ❌ Missing: `StudentExam` / `ExamResult` Table
Not in existing schema. Needs creation:

| Field | Type | Notes |
|-------|------|-------|
| `id` | String | @id @default(uuid()) |
| `organizationId` | String | FK → Organization |
| `studentId` | String | FK → Student |
| `examTypeId` | String | FK → LookupValue (StudentExamType) |
| `examModeId` | String | FK → LookupValue (ExamMode: ONLINE/OFFLINE) |
| `examStatusId` | String | FK → LookupValue (ExamStatus) |
| `examAt` | DateTime | Exam date |
| `examResult` | String | Result/Grade |
| `examFileKey` | String | Cloudinary key only |
| `createdAt` | DateTime | @default(now()) |

**RLS Requirements**:
- `@@unique([id, organizationId])`
- `@@index([organizationId, studentId])`
- `@@index([organizationId, examStatusId])`

### Phase 6: Physical Documents
#### ❌ Missing: Enhanced `StudentDocument` support
*StudentDocument exists but needs examination:* See lines 1255-1283. Already has:
- `id`, `organizationId`, `studentId`, `docTypeId`, `kind` (UPLOAD/SCAN/TRANSLATION)
- `version`, `fileKey`, `fileName`, `mimeType`, `status`, `translationStatus`
- `@@unique([id, organizationId])`
- `@@unique([organizationId, studentId, docTypeId, kind, version])`

**Enhancements needed**:
- Add `translationStatusId` FK → LookupValue for translation tracking
- Ensure `fileKey` only (no binary storage) - ✅ already done
- Add indexes for review workflow

### Phase 7: Invitation / Visa
#### ❌ Missing: `CollegeApplicationVisaStatus` tracking
Already partially covered:
- `CollegeApplication` has `visaStatusId` → LookupValue relation
- `CollegeApplication` has `visaFileKey` String
- `visaStatus` LookupValue relation exists

**Enhancements needed**:
- Ensure visa status workflow has proper LookupValue types
- Add `visaFileKey` as key-only storage (✅ already)

### Phase 8: Flight
#### ❌ Missing: `StudentFlight` Table
Not in existing schema. Needs creation:

| Field | Type | Notes |
|-------|------|-------|
| `id` | String | @id @default(uuid()) |
| `organizationId` | String | FK → Organization |
| `studentId` | String | FK → Student |
| `airline` | String | |
| `flightNumber` | String | |
| `fromAirport` | String | |
| `toAirport` | String | |
| `departureAt` | DateTime | |
| `ticketRef` | String | |
| `ticketFileKey` | String | Cloudinary key only |
| `status` | String | e.g., BOOKED, ISSUED, FLOWN |
| `createdAt` | DateTime | @default(now()) |

**RLS Requirements**:
- `@@unique([id, organizationId])`
- `@@unique([organizationId, studentId])` (one flight per student)
- `@@index([organizationId, studentId])`
- `@@index([organizationId, departureAt])`

### Phase 9: Batch
✅ **Already exists!** See `Batch` model (lines 229, and full definition later) and `BatchStudent` model.

- `Batch` table exists with `id`, `organizationId`, `name`, `startDate`, `endDate`, `isActive`
- `@@unique([organizationId, name])`
- `@@unique([id, organizationId])`
- `@@index([organizationId])`

- `BatchStudent` table exists (lines after Batch) with:
  - `@@id([organizationId, employeeId, collegeId])` pattern adapted
  - Links students to batches
  - Tracks batch membership

---

## 3. New Tables Detail with RLS & Constraints

### New Table: StudentExam
```prisma
model StudentExam {
  id               String   @id @default(cuid())
  organizationId   String
  studentId        String
  examTypeId       String?   @relation("ExamType", fields: [examTypeId, organizationId], references: [id, organizationId], onDelete: Restrict)
  examModeId       String?   @relation("ExamMode", fields: [examModeId, organizationId], references: [id, organizationId], onDelete: Restrict)
  examStatusId     String?   @relation("ExamStatus", fields: [examStatusId, organizationId], references: [id, organizationId], onDelete: Restrict)
  examAt           DateTime?
  examResult       String?
  examFileKey      String    // Cloudinary key only
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  student        Student   @relation(fields: [studentId, organizationId], references: [id, organizationId], onDelete: Cascade)

  @@unique([id, organizationId])
  @@unique([organizationId, studentId]) // one exam record per student
  @@index([organizationId, studentId])
  @@index([organizationId, examStatusId])
}
```

### New Table: StudentFlight
```prisma
model StudentFlight {
  id               String   @id @default(cuid())
  organizationId   String
  studentId        String
  airline          String?
  flightNumber     String?
  fromAirport      String?
  toAirport        String?
  departureAt      DateTime?
  ticketRef        String?
  ticketFileKey    String   // Cloudinary key only
  status           String   // BOOKED, ISSUED, FLOWN
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  student        Student   @relation(fields: [studentId, organizationId], references: [id, organizationId], onDelete: Cascade)

  @@unique([id, organizationId])
  @@unique([organizationId, studentId]) // one flight per student
  @@index([organizationId, studentId])
  @@index([organizationId, departureAt])
}
```

### New Table: Registration (if not using Payment.stage pattern)
Actually, the existing `Payment` table with `stage: PaymentStage` already handles this. The audit confirms:
- Payment.stage = REGISTRATION \| REMAINING ✅
- Payment already has `@@unique([organizationId, studentId, stage, attemptNo])` ✅
- No separate Registration table needed - use Payment with stage=REGISTRATION

---

## 4. Existing Tables: Required Changes & Risk

### ✅ Payment Table - No changes needed
- Already has `stage: PaymentStage` (REGISTRATION \| REMAINING)
- Already has `@@unique([organizationId, studentId, stage, attemptNo])`
- Already has balance calculation pattern (amount - paidOn tracking)
- **Risk**: NONE - already matches spec requirements

### ✅ Student Table - Minor index adjustment
- Already has `@@unique([organizationId, registrationNo])` ✅
- Already has `@@unique([userId, organizationId])` ✅
- Phone (`phone String`) - spec says "indexed, NOT unique" - need to verify
- **Risk**: LOW - may need to ensure `phone` is indexed but not unique (currently just a regular String field, no explicit index)

### ✅ Lead Table - No changes needed
- Already has `@@unique([organizationId, normalizedPhone])` with where clause ✅
- Already has `@@unique([organizationId, normalizedEmail])` ✅
- Phone handling already org-scoped and unique where deletedAt IS NULL ✅

### ✅ CollegeApplication - No changes needed
- Already has proper visa/invitation status tracking ✅
- Already has unique constraints on (organizationId, studentId, collegeId) and (organizationId, studentId, preference) ✅

### ✅ StudentDocument - No changes needed
- Already has fileKey only (no file column) ✅
- Already has version tracking ✅
- Already has proper kind enum (UPLOAD/SCAN/TRANSLATION) ✅

### ⚠️ Organization - Add RLS settings
**Required**: Enable RLS on all new tables with proper policies
- `ENABLE` RLS on all tables
- `USING` clause: `organizationId = current_setting('app.organization_id')::text` (or equivalent)
- `WITH CHECK` clause: Same as USING for INSERT/UPDATE

**Tables needing RLS enable**:
- StudentExam (new)
- StudentFlight (new)
- Any other new tables

**Risk**: MEDIUM - RLS policy misconfiguration could expose data across organizations

---

## 5. Migration Order & Phase Dependencies

### Migration 1: Foundation (already migrated)
- Organization, User, Role, Permission tables
- No new migrations needed

### Migration 2: Leads (already migrated)
- Lead, Contact, LeadSource, LeadCampaign, LeadStatus tables
- No new migrations needed

### Migration 3: Registration
- **Depends on**: Foundation + Leads
- **Changes**: 
  - Payment table already has stage support - no migration needed
  - Add `Registration` entries via Payment stage=REGISTRATION
  - No new table required (reuse Payment)

### Migration 4: Admission
- **Depends on**: Foundation + Leads + Registration
- **Changes**:
  - CollegeApplication already exists - verify data migration
  - No new tables

### Migration 5: Translation / Exam
- **Depends on**: Foundation + Admission
- **Changes**:
  - CREATE TABLE StudentExam
  - Enable RLS
  - Insert exam type lookup values

### Migration 6: Physical Documents
- **Depends on**: Foundation + Admission
- **Changes**:
  - StudentDocument already exists - verify schema
  - Add lookup values for doc types, statuses, translation statuses

### Migration 7: Invitation / Visa
- **Depends on**: Foundation + Admission + Translation
- **Changes**:
  - CollegeApplication visaStatus tracking already exists
  - Update lookup values for visa statuses

### Migration 8: Flight
- **Depends on**: Foundation + Admission + Translation / Exam
- **Changes**:
  - CREATE TABLE StudentFlight
  - Enable RLS with USING/WITH CHECK on organizationId
  - Add flight lookup values

### Migration 9: Batch
- **Depends on**: Foundation + Leads + Admission
- **Changes**:
  - Batch and BatchStudent already exist
  - Verify data and RLS policies

### Migration 10: Final RLS Enable
- **Depends on**: All above
- **Changes**:
  - Enable RLS on ALL tables with organization-scoped policies
  - Add `app.organization_id` session variable setup
  - Test cross-org data isolation

---

## 5. Summary of Required Actions

### ✅ Will Reuse (No Changes)
1. **User** - Full auth reuse with organization scoping
2. **Role** - Custom role infrastructure exists
3. **Permission** - Via CustomRoleGrant with org-scoped uniques
4. **Organization** - Core entity, already has workspaceType, status
5. **Auth/Student Login** - User table with email/password/hash

### ⚠️ Minor Adjustments (Low Risk)
1. **Student.phone** - Ensure indexed but NOT unique (currently no explicit index, just a field)
2. **Payment.stage** - Verify REGISTRATION\|REMAINING enum values are properly seeded
3. **CollegeApplication visa/invitation** - Verify LookupValue relations are complete

### ❌ New Tables (Create Migrations)
1. **StudentExam** - Exam result tracking (Phase 5: Translation/Exam)
2. **StudentFlight** - Flight/airline tracking (Phase 8: Flight)

### ✅ Already Covered (No New Tables)
- Registration: Use Payment with stage=REGISTRATION
- Documents: StudentDocument exists with fileKey only
- Batches: Batch + BatchStudent exist
- Invitations: CollegeApplication has invitationStatus tracking

### 📋 Post-Audit Actions (Wait for Approval)
1. Do NOT run `prisma migrate reset`
2. Do NOT modify existing table structures unless required
3. Create Prisma migrations for: StudentExam, StudentFlight (if approved)
4. Add RLS policies on all tables with organizationId filtering
5. Seed lookup values for: exam types, exam modes, exam statuses, flight statuses
6. Test organization data isolation
7. Run `npm run build` and `npx tsc --noEmit` to verify

### 🚫 Forbidden Actions
- ❌ Database reset/rollback
- ❌ Making phone unique (spec says indexed only)
- ❌ Adding ledger table for payments (spec: balance calculated, no ledger)
- ❌ Storing file binaries in DB (spec: keys only, private storage)
- ❌ Proceeding without approval after audit

---
*Audit completed: Organization reuse analysis, phase-wise missing table identification, RLS/composite FK specification, existing table risk assessment, and migration ordering provided. Awaiting approval before migration execution.*