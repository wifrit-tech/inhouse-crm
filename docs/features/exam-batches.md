# Exam Batches
**Status:** In progress | **Last updated:** 2026-12-31 | **Owner area:** Admissions

## 1. What it does
Groups students for a written exam or an interview and sends them the meeting link. The page is `/batches/exams`, under the Batch heading. It is separate from travel batches: a student can be in both.

1. A student whose translation is marked Received is **Exam Pending**.
2. The admin creates an exam batch with a name, type (Written or Interview), date, time, meeting link and students. The students become **Scheduled**.
3. In View, the admin sends the link by email or WhatsApp.
4. After the exam the admin sets Passed or Failed for each student.

## 2. Who can use it
The Organization Admin of an INTERNAL workspace only.

## 3. Endpoints
All paths start with `/api/organization/exam-batches`. POST, PUT and DELETE need CSRF.

| Method | Path | Purpose |
|---|---|---|
| GET, POST | `/` | List or create batches |
| GET | `/summary`, `/students`, `/eligible?type=` | Totals, students with their exam status, students who can join |
| GET, PUT, DELETE | `/:batchId` | Open, change, or delete an empty batch |
| POST | `/:batchId/students` | Add up to 100 students |
| DELETE | `/:batchId/students/:memberId` | Remove a student without a result |
| POST | `/:batchId/students/:memberId/move` | `{ toBatchId }`: move a student without a result |
| POST | `/:batchId/students/:memberId/result` | `PENDING`, `PASSED` or `FAILED` |
| POST | `/:batchId/send-email` | Email up to 10 students; the page repeats the call |
| POST | `/:batchId/whatsapp-opened` | Record that WhatsApp was opened |

## 4. Business rules
- The page opens on the Students tab, so that a student whose translation was just received is visible before any batch exists.
- Edit on the Students tab changes one student: the exam batch or the result. A student with a result must first be set back to Scheduled to change the batch. Edit on the Exam Batches tab changes the name, time, link and instructions for everyone in the batch.
- A student can have one coming or passed exam of each type. After Failed they can join a new batch of the same type.
- Students whose exam was already finished in the application (Completed, Passed, Not required) are not listed. Failed ones are.
- Creating and adding is all or nothing. The type of a batch cannot change.
- The exam date, type and status are copied to the college application, so the application and the student portal agree. An exam still to come counts first, then the last one. The student gets an update and a notification.
- The two exam types are added to the lookup category `college_application.exam_type` when missing.
- Changing the name, time, link or instructions clears the sent marks. A new time or link is also shown to the student in the portal.
- Nothing can be sent after the exam time, or without a meeting link or instructions. The link must start with `https://`.
- Email uses the SMTP settings of the API. WhatsApp opens on the admin's device with the message filled in, one student at a time, and the admin presses Send. The CRM records only that it was opened. Automatic WhatsApp messages would need the WhatsApp Business API, which is not connected for sending.
- Ten-digit mobiles are treated as Indian (+91).

## 5. Data
Migration `20261231140000_exam_batches`: tables `ExamBatch` and `ExamBatchStudent`, with forced RLS and same-organization foreign keys. Use `tenantTransaction`. Audit actions start with `exam_batch.`. Addresses and message texts are not logged.

## 6. Files and tests
- API: `apps/api/src/modules/exam-batches/*`, `apps/api/src/config/swagger-exam-batches.ts`
- Web: `apps/web/src/features/exam-batches/*`, `apps/web/src/app/batches/exams`
- Test: `exam-batches.integration.test.ts`, which needs the migration in `crm_permissions_test` and never sends a real email.
