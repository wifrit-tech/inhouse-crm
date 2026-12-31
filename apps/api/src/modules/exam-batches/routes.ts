import { Router, type Request } from "express";
import type { z } from "zod";
import { withTenant } from "../../middleware/with-tenant.js";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { account, asyncRoute } from "../admissions/route-support.js";
import { pageMeta, parseQuery } from "../batches/student-routes.js";
import { batchListSchema, eligibleSchema, examSummary, listEligible, listExamBatches, listExamStudents, studentListSchema } from "./list.js";
import {
  addExamStudents, createExamBatch, createSchema, deleteExamBatch, examBatchDetail, markWhatsappOpened, membersSchema, moveExamStudent, moveSchema, removeExamStudent,
  resultSchema, sendExamEmails, setExamResult, studentsSchema, updateExamBatch, updateSchema,
} from "./service.js";

export const examBatchRouter = Router();

const guard = withTenant("applications:manage");

/** INTERNAL workspaces only. The module belongs to the Organization Admin, whatever permissions others hold. */
const examAdmin = async (req: Request) => {
  const a = await account(req);
  if (!a.isAdmin) throw new ApiError(403, "FORBIDDEN", "Only an Organization Admin can manage exam batches.");
  return a;
};
const parseBody = <T extends z.ZodType>(schema: T, req: Request, message: string): z.infer<T> => {
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", message);
  return parsed.data;
};
const DETAILS = "Enter a name, a date and a time. The meeting link must start with https://.";
const STUDENTS = "Select between 1 and 100 students.";
const batchId = (req: Request) => String(req.params.batchId);
const memberId = (req: Request) => String(req.params.memberId);

examBatchRouter.get("/", guard, asyncRoute(async (req, res) => {
  const a = await examAdmin(req);
  const query = parseQuery(batchListSchema, req);
  const { rows, total } = await listExamBatches(a.organizationId, query);
  sendResponse(res, 200, "Exam batches retrieved.", rows, pageMeta(total, query));
}));

examBatchRouter.get("/summary", guard, asyncRoute(async (req, res) => {
  const a = await examAdmin(req);
  sendResponse(res, 200, "Exam totals retrieved.", await examSummary(a.organizationId));
}));

examBatchRouter.get("/students", guard, asyncRoute(async (req, res) => {
  const a = await examAdmin(req);
  const query = parseQuery(studentListSchema, req);
  const { rows, total } = await listExamStudents(a.organizationId, query);
  sendResponse(res, 200, "Students retrieved.", rows, pageMeta(total, query));
}));

examBatchRouter.get("/eligible", guard, asyncRoute(async (req, res) => {
  const a = await examAdmin(req);
  const query = parseQuery(eligibleSchema, req);
  const { rows, total } = await listEligible(a.organizationId, query);
  sendResponse(res, 200, "Students retrieved.", rows, pageMeta(total, query));
}));

examBatchRouter.post("/", guard, asyncRoute(async (req, res) => {
  const a = await examAdmin(req);
  sendResponse(res, 201, "Exam batch created.", await createExamBatch(a, parseBody(createSchema, req, `${DETAILS} ${STUDENTS}`)));
}));

examBatchRouter.get("/:batchId", guard, asyncRoute(async (req, res) => {
  const a = await examAdmin(req);
  sendResponse(res, 200, "Exam batch retrieved.", await examBatchDetail(a.organizationId, batchId(req)));
}));

examBatchRouter.put("/:batchId", guard, asyncRoute(async (req, res) => {
  const a = await examAdmin(req);
  sendResponse(res, 200, "Exam batch updated.", await updateExamBatch(a, batchId(req), parseBody(updateSchema, req, DETAILS)));
}));

examBatchRouter.delete("/:batchId", guard, asyncRoute(async (req, res) => {
  const a = await examAdmin(req);
  sendResponse(res, 200, "Exam batch deleted.", await deleteExamBatch(a, batchId(req)));
}));

examBatchRouter.post("/:batchId/students", guard, asyncRoute(async (req, res) => {
  const a = await examAdmin(req);
  sendResponse(res, 200, "Students added.", await addExamStudents(a, batchId(req), parseBody(studentsSchema, req, STUDENTS).applicationIds));
}));

examBatchRouter.delete("/:batchId/students/:memberId", guard, asyncRoute(async (req, res) => {
  const a = await examAdmin(req);
  sendResponse(res, 200, "Student removed.", await removeExamStudent(a, batchId(req), memberId(req)));
}));

examBatchRouter.post("/:batchId/students/:memberId/move", guard, asyncRoute(async (req, res) => {
  const a = await examAdmin(req);
  const { toBatchId } = parseBody(moveSchema, req, "Choose the new exam batch.");
  sendResponse(res, 200, "Student moved.", await moveExamStudent(a, batchId(req), memberId(req), toBatchId));
}));

examBatchRouter.post("/:batchId/students/:memberId/result", guard, asyncRoute(async (req, res) => {
  const a = await examAdmin(req);
  const { result } = parseBody(resultSchema, req, "Choose Pending, Passed or Failed.");
  sendResponse(res, 200, "Result saved.", await setExamResult(a, batchId(req), memberId(req), result));
}));

examBatchRouter.post("/:batchId/send-email", guard, asyncRoute(async (req, res) => {
  const a = await examAdmin(req);
  const { memberIds } = parseBody(membersSchema, req, "Select between 1 and 10 students.");
  sendResponse(res, 200, "Emails processed.", await sendExamEmails(a, batchId(req), memberIds));
}));

examBatchRouter.post("/:batchId/whatsapp-opened", guard, asyncRoute(async (req, res) => {
  const a = await examAdmin(req);
  const { memberIds } = parseBody(membersSchema, req, "Select between 1 and 10 students.");
  sendResponse(res, 200, "Saved.", await markWhatsappOpened(a, batchId(req), memberIds));
}));
