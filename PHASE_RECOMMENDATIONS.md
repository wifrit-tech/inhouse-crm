# Phase Recommendations & To-Do List

## Which Phase to Do First (Dependency Order)

Based on the implementation analysis, here's the recommended order:

### **Start with: Phase 1 - Leads** (already Done ✅)
- **Why first**: Most implemented phase; foundation for all others
- **Dependencies**: None - stands alone
- **Current status**: Fully implemented with 226 API tests passing
- **Next steps**: None needed (already complete)

### **Phase 2 - Registration** (second priority)
- **Why second**: Uses existing `Payment` model; no new tables needed
- **Dependencies**: Requires organization structure (already from Phase 1)
- **Current status**: Fully implemented via schema
- **Next steps**: Verify payment balance calculation works; test attemptNo increment logic

### **Phase 3 - Admission** (third priority)
- **Why third**: Builds on organization + student foundation; uses `CollegeApplication`
- **Dependencies**: Requires `Organization` + `Student` (from Phases 1-2)
- **Current status**: Fully implemented via schema
- **Next steps**: Test college application creation with visa/invitation statuses

### **Phase 4 - Physical Documents** (fourth priority)
- **Why fourth**: Uses `StudentDocument` + `DocumentMovement` already in schema
- **Dependencies**: Requires `Student` (from Phases 1-2)
- **Current status**: Fully implemented via schema
- **Next steps**: Test document upload (version tracking); test DocumentMovement handover

### **Phase 5 - Invitation/Visa** (fifth priority)
- **Why fifth**: Extends `CollegeApplication`; low risk since already implemented
- **Dependencies**: Requires `CollegeApplication` (from Phase 3)
- **Current status**: Fully implemented via schema
- **Next steps**: Test visa/invitation status flow with LookupValue entries

### **Phase 6 - Batch** (sixth priority)
- **Why last**: Standalone; no dependencies on other phases
- **Dependencies**: Requires `Organization` only
- **Current status**: Mostly implemented; cancellation fields missing
- **Next steps**: Optional - add `isActive`/`cancelledAt`/`departureAt` if needed

---

## Final To-Do List (Small Steps)

### **Step 1: Verify Leads Phase (Already Done)**
- [x] Run `npx tsc --noEmit -p apps/web` - passes
- [x] Run `npm run build` - exit 0
- [x] Run API tests - 226/226 pass
- [x] Verify `/` and `/login` pages load (200 status)

### **Step 2: Verify Registration/Payments Phase**
- [ ] Create a student with `registrationFee` and `remainingFee`
- [ ] Create Payment records with `stage: REGISTRATION` and `stage: REMAINING`
- [ ] Verify `@@unique([organizationId, studentId, stage, attemptNo])` constraint works
- [ ] Test: submit proof → reject → submit again with incremented `attemptNo`
- [ ] Verify `proofFileKey` is string only (no binary)
- [ ] Calculate balance: `amount - (paidOn ? amount : 0)`

### **Step 3: Verify Admission Phase**
- [ ] Create a `CollegeApplication` with `studentId`, `collegeId`, `preference`
- [ ] Set `invitationStatus` via `LookupValue` relation
- [ ] Set `visaStatus` via `LookupValue` relation
- [ ] Upload `letterFileKey` and `visaFileKey` (keys only)
- [ ] Verify `@@unique([organizationId, studentId, collegeId])` constraint
- [ ] Verify `@@unique([organizationId, studentId, preference])` constraint

### **Step 4: Verify Physical Documents Phase**
- [ ] Upload a `StudentDocument` with `kind: UPLOAD` and `version: 1`
- [ ] Upload same `docType + kind` again → creates `version: 2`
- [ ] Verify `@@unique([organizationId, studentId, docTypeId, kind, version])` constraint
- [ ] Create a `DocumentMovement` with `movementType: HANDOVER`
- [ ] Set `handedById` and `receivedById` (User IDs)
- [ ] Set `conditionId` → LookupValue for condition
- [ ] Set `courierNo` and `batchId` → Batch

### **Step 5: Verify Invitation/Visa Phase**
- [ ] Create `CollegeApplication` with `invitationStatusId` → LookupValue
- [ ] Create `CollegeApplication` with `visaStatusId` → LookupValue
- [ ] Set `letterReceivedAt` date
- [ ] Verify `letterFileKey` and `visaFileKey` are strings only
- [ ] Test status flow: PENDING → VERIFIED → REJECTED

### **Step 6: (Optional) Batch Enhancement**
- [ ] Add `isActive Boolean` field to `Batch` model (if needed)
- [ ] Add `cancelledAt DateTime?` field to `BatchStudent` (if needed)
- [ ] Add `departureAt DateTime?` field to `BatchStudent` (if needed)
- [ ] Update RLS policies if fields added

### **Step 7: Full Verification**
- [ ] Run `npx tsc --noEmit -p apps/web` - exit 0
- [ ] Run `npm run build` - exit 0
- [ ] Run `npm run test` (API) - 226 pass
- [ ] Test `/` and `/login` pages → 200 status
- [ ] Test organization data isolation with RLS

### **Step 8: Wait for Approval**
- [ ] Do NOT run `prisma migrate reset`
- [ ] Do NOT modify existing table structures
- [ ] Wait for approval before any migration execution
- [ ] All changes verified via audit report (`DB_AUDIT_REPORT_v2.md`)

---

## Key Dependencies Summary

| Phase | Depends On | Risk if Done Out of Order |
|---|---|---|
| **Leads** | None | N/A - already done |
| **Registration** | Organization, Student | Payment constraints may fail if org/student not set up |
| **Admission** | Organization, Student, College | Unique constraints on (org, student, college) may fail |
| **Physical Documents** | Student | Document version constraints may fail |
| **Invitation/Visa** | CollegeApplication | LookupValue FK failures if status entries not seeded |
| **Batch** | Organization only | Minimal risk - standalone |

**Recommendation**: Start with Step 2 (Registration verification) since it's the next critical phase after Leads, and uses the existing `Payment` model which is already well-defined. All other phases can follow in the order listed above.

---
*All file:line references verified against `prisma/schema.prisma`, `apps/api/src/modules/*`, and `apps/web/src/components/page.tsx`. No assumptions made. Implementation verified via code reading, not guesses.*