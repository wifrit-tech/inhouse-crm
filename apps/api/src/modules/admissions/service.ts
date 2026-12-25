import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import { ApiError } from "../../lib/errors.js";
import { getUserEffectivePermissionScope } from "../../lib/access/effective-permissions.js";

type Tx = Parameters<Parameters<typeof tenantTransaction>[1]>[0];

const REGISTRATION_ELIGIBLE = {
  payments: { some: { stage: "REGISTRATION" as const, status: "VERIFIED" as const } },
};

export const buildAdmissionApplicationWhere = (input: {
  organizationId: string;
  userId: string;
  isAdmin: boolean;
  canAssign?: boolean;
  canUpdateAssignedCollege?: boolean;
  collegeId?: string;
  preference?: number;
  statusCode?: string;
  examStatusCode?: string;
  search?: string;
}) => ({
  organizationId: input.organizationId,
  withdrawnAt: null,
  student: { cancelledAt: null, ...REGISTRATION_ELIGIBLE },
  ...(input.isAdmin ? {} : input.canAssign ? {
    OR: [
      { assignedToId: null },
      { assignedToId: input.userId, college: { employeeAccess: { some: { organizationId: input.organizationId, employeeId: input.userId } } } },
    ],
  } : {
    assignedToId: input.userId,
    college: { employeeAccess: { some: { organizationId: input.organizationId, employeeId: input.userId } } },
  }),
  ...(input.collegeId ? { collegeId: input.collegeId } : {}),
  ...(input.preference ? { preference: input.preference } : {}),
  ...(input.statusCode ? { status: { code: input.statusCode } } : {}),
  ...(input.examStatusCode ? { examStatus: { code: input.examStatusCode } } : {}),
  ...(input.search ? {
    student: {
      cancelledAt: null,
      ...REGISTRATION_ELIGIBLE,
      OR: [
        { fullName: { contains: input.search, mode: "insensitive" as const } },
        { registrationId: { contains: input.search, mode: "insensitive" as const } },
        { phone: { contains: input.search } },
      ],
    },
  } : {}),
});

export const buildAdmissionApplicationUpdateWhere = (input: Parameters<typeof buildAdmissionApplicationWhere>[0]) => ({
  organizationId: input.organizationId,
  withdrawnAt: null,
  student: { cancelledAt: null, ...REGISTRATION_ELIGIBLE },
  ...(!input.isAdmin && !input.canAssign && !input.canUpdateAssignedCollege
    ? { assignedToId: input.userId }
    : {}),
  ...(!input.isAdmin
    ? { college: { employeeAccess: { some: { organizationId: input.organizationId, employeeId: input.userId } } } }
    : {}),
});

export const buildAdmissionOverviewWhere = (input: { organizationId: string; userId: string; isAdmin: boolean; canAssign?: boolean }) => ({
  organizationId: input.organizationId,
  withdrawnAt: null,
  student: { cancelledAt: null, ...REGISTRATION_ELIGIBLE },
  ...(input.isAdmin ? {} : input.canAssign ? {
    OR: [
      { assignedToId: null },
      { assignedToId: input.userId, college: { employeeAccess: { some: { organizationId: input.organizationId, employeeId: input.userId } } } },
    ],
  } : {
    assignedToId: input.userId,
    college: { employeeAccess: { some: { organizationId: input.organizationId, employeeId: input.userId } } },
  }),
});

export const studentSafeUpdate = (row: {
  id: string;
  eventType: string;
  studentMessage: string | null;
  createdAt: Date;
  application: { college: { name: string } };
}) => ({
  id: row.id,
  collegeName: row.application.college.name,
  event: row.eventType,
  message: row.studentMessage,
  createdAt: row.createdAt,
});

const requireCollegeAccess = async (
  tx: Parameters<Parameters<typeof tenantTransaction>[1]>[0],
  organizationId: string,
  userId: string,
  collegeId: string,
) => {
  const access = await tx.employeeCollegeAccess.findUnique({
    where: { organizationId_employeeId_collegeId: { organizationId, employeeId: userId, collegeId } },
    select: { collegeId: true },
  });
  if (!access) throw new ApiError(403, "FORBIDDEN", "You do not have access to this college application.");
};

export const assertAssignedApplicationAccess = async (tx: Tx, organizationId: string, userId: string, application: { assignedToId: string | null; collegeId: string }) => {
  if (application.assignedToId !== userId) throw new ApiError(403, "FORBIDDEN", "You do not have access to this application.");
  await requireCollegeAccess(tx, organizationId, userId, application.collegeId);
};

export const getAdmissionApplication = async (input: {
  organizationId: string;
  userId: string;
  isAdmin: boolean;
  canAssign?: boolean;
  canUpdateAssignedCollege?: boolean;
  applicationId: string;
}) => tenantPrisma.collegeApplication.findFirst({
  where: { ...buildAdmissionApplicationWhere(input), id: input.applicationId },
  select: {
    id: true, studentId: true, collegeId: true, preference: true, assignedToId: true,
    status: { select: { code: true, label: true } }, letterReceivedAt: true, letterFileKey: true,
    examAt: true, examResult: true, remarks: true,
    examType: { select: { id: true, code: true, label: true } },
    examMode: { select: { id: true, code: true, label: true } },
    examStatus: { select: { id: true, code: true, label: true } },
    invitationStatus: { select: { code: true, label: true } }, invitationFileKey: true,
    visaStatus: { select: { code: true, label: true } }, visaFileKey: true,
    college: { select: { id: true, name: true, city: true, country: true } },
    assignedTo: { select: { id: true, name: true, email: true } },
    student: {
      select: {
        id: true, fullName: true, firstName: true, middleName: true, lastName: true,
        airline: true, flightNumber: true, fromAirport: true, toAirport: true, departureAt: true, ticketRef: true, ticketFileKey: true,
        ticketStatus: { select: { code: true, label: true } },
        email: true, phone: true, address: true, gender: true, dob: true,
        registrationId: true, fatherName: true, fatherMobile: true, motherName: true,
        motherMobile: true, district: true, pinCode: true, hsPassYear: true,
        hsMarks: true, neetScore: true, branch: { select: { branchName: true } },
        state: { select: { name: true } }, user: { select: { email: true } },
        lead: { select: { assignedTo: { select: { id: true, name: true, email: true } } } },
        documents: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true, fileName: true, mimeType: true, version: true, createdAt: true,
            docType: { select: { label: true, code: true } }, status: { select: { code: true, label: true } }, rejectReason: true,
          },
        },
      },
    },
    histories: {
      orderBy: { createdAt: "desc" },
      select: { id: true, eventType: true, previousValue: true, newValue: true, internalRemarks: true, studentMessage: true, createdAt: true, changedBy: { select: { id: true, name: true } } },
    },
    assignmentHistory: {
      orderBy: { createdAt: "desc" },
      select: { id: true, createdAt: true, previousAssignee: { select: { name: true } }, newAssignee: { select: { name: true } }, changedBy: { select: { name: true } } },
    },
  },
});

export const buildAdmissionCollegeWhere = (organizationId: string, userId: string) =>
  ({ organizationId, isActive: true, employeeAccess: { some: { organizationId, employeeId: userId } } });

export const listAdmissionColleges = (organizationId: string, userId: string) =>
  tenantPrisma.college.findMany({
    where: buildAdmissionCollegeWhere(organizationId, userId),
    orderBy: { name: "asc" },
    select: { id: true, name: true, city: true, country: true },
  });

export const hasAdmissionCollegeAccess = (organizationId: string, userId: string, collegeId: string) =>
  tenantPrisma.employeeCollegeAccess.findUnique({
    where: { organizationId_employeeId_collegeId: { organizationId, employeeId: userId, collegeId } },
    select: { collegeId: true },
  }).then(Boolean);

export const listAdmissionApplications = async (input: {
  organizationId: string; userId: string; isAdmin: boolean; canAssign?: boolean; collegeId?: string;
  preference?: number; statusCode?: string; examStatusCode?: string; search?: string;
  page: number; pageSize: number;
}) => {
  const where = buildAdmissionApplicationWhere(input);
  const [rows, total] = await Promise.all([
    tenantPrisma.collegeApplication.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
      select: {
        id: true, preference: true, updatedAt: true,
        status: { select: { code: true, label: true } },
        examStatus: { select: { code: true, label: true } },
        college: { select: { id: true, name: true } },
        student: { select: { id: true, fullName: true, registrationId: true, phone: true } },
      },
    }),
    tenantPrisma.collegeApplication.count({ where }),
  ]);
  return { rows, total };
};

export const admissionOverview = async (input: { organizationId: string; userId: string; isAdmin: boolean; canAssign?: boolean; canUpdateAssignedCollege?: boolean }) => {
  const where = buildAdmissionOverviewWhere(input);
  const [applications, colleges] = await Promise.all([
    tenantPrisma.collegeApplication.findMany({
      where,
      select: {
        id: true, preference: true, assignedToId: true, status: { select: { code: true } },
        examStatus: { select: { code: true } },
        college: { select: { id: true, name: true } },
        student: { select: { id: true, fullName: true, registrationId: true } },
      },
    }),
    input.isAdmin
      ? tenantPrisma.college.findMany({ where: { organizationId: input.organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } })
      : tenantPrisma.college.findMany({ where: { organizationId: input.organizationId, isActive: true, employeeAccess: { some: { organizationId: input.organizationId, employeeId: input.userId } } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const statusCodes = applications.map((application) => application.status?.code ?? "NOT_APPLIED");
  const examCodes = applications.map((application) => application.examStatus?.code ?? "PENDING");
  const statusSummary = {
    notApplied: statusCodes.filter((code) => ["NOT_APPLIED", "CREATED", "DOCUMENTS_PENDING", "READY_FOR_SUBMISSION"].includes(code)).length,
    applied: statusCodes.filter((code) => code === "APPLIED").length,
    underReview: statusCodes.filter((code) => code === "UNDER_COLLEGE_REVIEW").length,
    letterReceived: statusCodes.filter((code) => code === "ADMISSION_LETTER_RECEIVED").length,
    rejected: statusCodes.filter((code) => code === "REJECTED").length,
    examPending: examCodes.filter((code) => ["PENDING", "SCHEDULED", "RESCHEDULED"].includes(code)).length,
    examPassed: examCodes.filter((code) => code === "PASSED").length,
  };
  return {
    total: applications.length,
    statusSummary,
    colleges: colleges.map((college) => {
      const rows = applications.filter((application) => application.college.id === college.id);
      return { ...college, total: rows.length, firstPreference: rows.filter((row) => row.preference === 1).length, secondPreference: rows.filter((row) => row.preference === 2).length };
    }),
    applications: applications.map((application) => ({ id: application.id, student: application.student, college: application.college, preference: application.preference, assignedToId: application.assignedToId, status: application.status?.code ?? "CREATED", examStatus: application.examStatus?.code ?? "PENDING" })),
  };
};

export const admissionProfile = async (organizationId: string, userId: string) => {
  const user = await tenantPrisma.user.findFirst({
    where: { id: userId, organizationId, status: "ACTIVE" },
    select: { id: true, name: true, email: true, role: true, branchLinks: { select: { branch: { select: { branchName: true } } } } },
  });
  if (!user) throw new ApiError(404, "NOT_FOUND", "Profile not found.");
  const manageScope = user.role === "CRM_ORGANIZATION_ADMIN" ? "ALL" : await getUserEffectivePermissionScope(tenantPrisma as unknown as import("../../generated/prisma/client.js").PrismaClient, organizationId, userId, "applications:manage");
  const studentWriteScope = user.role === "CRM_ORGANIZATION_ADMIN" ? "ALL" : await getUserEffectivePermissionScope(tenantPrisma as unknown as import("../../generated/prisma/client.js").PrismaClient, organizationId, userId, "students:write");
  const canManage = manageScope !== "NONE" || studentWriteScope !== "NONE";
  const canAssign = manageScope === "ALL";
  const colleges = canAssign
    ? await tenantPrisma.college.findMany({ where: { organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, city: true, country: true } })
    : await listAdmissionColleges(organizationId, userId);
  return { ...user, colleges, canManage, canAssign, canUpdateAssignedCollege: studentWriteScope !== "NONE", canWithdraw: user.role === "CRM_ORGANIZATION_ADMIN" };
};

const notifyPeople = async (
  tx: Parameters<Parameters<typeof tenantTransaction>[1]>[0],
  organizationId: string,
  userIds: Array<string | null | undefined>,
  type: string,
  payload: Record<string, string>,
) => {
  const uniqueUserIds = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  if (uniqueUserIds.length)
    await tx.notification.createMany({ data: uniqueUserIds.map((userId) => ({ organizationId, userId, type, payload })) });
};

const applicationActor = (tx: Parameters<Parameters<typeof tenantTransaction>[1]>[0], organizationId: string, userId: string) =>
  tx.user.findFirst({ where: { id: userId, organizationId }, select: { id: true, role: true } });

export const updateApplicationStatusInTransaction = async (tx: Tx, input: {
  organizationId: string; userId: string; isAdmin: boolean; canAssign?: boolean; canUpdateAssignedCollege?: boolean; applicationId: string;
  statusCode: string; remarks?: string;
}) => {
  const actor = await applicationActor(tx, input.organizationId, input.userId);
  if (!actor) throw new ApiError(401, "UNAUTHORIZED", "Your session has expired.");
  const application = await tx.collegeApplication.findFirst({
    where: { ...buildAdmissionApplicationUpdateWhere(input), id: input.applicationId },
    select: { id: true, collegeId: true, studentId: true, preference: true, assignedToId: true, statusId: true, status: { select: { code: true, label: true } }, letterFileKey: true, college: { select: { name: true } }, student: { select: { userId: true, lead: { select: { assignedToId: true } } } } },
  });
  if (!application) {
    const candidate = await tx.collegeApplication.findFirst({
      where: { id: input.applicationId, organizationId: input.organizationId, withdrawnAt: null },
      select: { id: true, assignedToId: true, collegeId: true },
    });
    const collegeAccess = candidate
      ? await tx.employeeCollegeAccess.findUnique({
          where: { organizationId_employeeId_collegeId: { organizationId: input.organizationId, employeeId: input.userId, collegeId: candidate.collegeId } },
          select: { collegeId: true },
        })
      : null;
    console.error("admission.status.update_denied", {
      applicationId: input.applicationId,
      organizationId: input.organizationId,
      userId: input.userId,
      applicationFoundInOrganization: Boolean(candidate),
      assignedToCurrentUser: candidate?.assignedToId === input.userId,
      hasCollegeAccess: Boolean(collegeAccess),
    });
    throw new ApiError(input.isAdmin ? 404 : 403, input.isAdmin ? "NOT_FOUND" : "FORBIDDEN", input.isAdmin ? "Application not found." : "You do not have access to this college application.");
  }
  if (!input.isAdmin && !input.canAssign) await requireCollegeAccess(tx, input.organizationId, input.userId, application.collegeId);
  const status = await tx.lookupValue.findFirst({ where: { organizationId: input.organizationId, category: "college_application.status", code: input.statusCode, isActive: true }, select: { id: true, label: true, code: true } });
  if (!status) throw new ApiError(400, "VALIDATION_ERROR", "The requested application status is not configured.");
  if (status.code === "ADMISSION_LETTER_RECEIVED" && !application.letterFileKey)
    throw new ApiError(409, "LETTER_REQUIRED", "Upload the admission letter before setting this status.");
  if (application.statusId === status.id && input.remarks === undefined) return application;
  await tx.collegeApplication.update({ where: { id: application.id, organizationId: input.organizationId }, data: { statusId: status.id, ...(input.remarks !== undefined ? { remarks: input.remarks } : {}) } });
  await tx.collegeApplicationHistory.create({
    data: { organizationId: input.organizationId, applicationId: application.id, changedById: input.userId, eventType: "APPLICATION_STATUS", previousValue: application.status?.code ?? null, newValue: status.code, studentMessage: `Application to ${application.college.name}: status changed to ${status.label}.`, internalRemarks: input.remarks ?? null },
  });
  await tx.auditLog.create({ data: { organizationId: input.organizationId, actorUserId: input.userId, action: "admission.application_status_updated", recordType: "CollegeApplication", recordId: application.id, metadata: { from: application.status?.code ?? null, to: status.code, reason: input.remarks?.trim() ?? null } } });
  await notifyPeople(tx, input.organizationId, [application.student.userId, application.student.lead?.assignedToId], "admission.application_status_updated", { applicationId: application.id, status: status.code, message: `Application to ${application.college.name}: status changed to ${status.label}.` });
  return { id: application.id, status: { code: status.code, label: status.label } };
};

export const updateApplicationStatus = (input: {
  organizationId: string; userId: string; isAdmin: boolean; canAssign?: boolean; canUpdateAssignedCollege?: boolean; applicationId: string;
  statusCode: string; remarks?: string;
}) => tenantTransaction(input.organizationId, (tx) => updateApplicationStatusInTransaction(tx, input));

export const updateApplicationExam = async (input: {
  organizationId: string; userId: string; isAdmin: boolean; canAssign?: boolean; canUpdateAssignedCollege?: boolean; applicationId: string;
  examTypeId?: string | null; examAt?: Date | null; examModeId?: string | null;
  examStatusCode: string; examResult?: string | null; remarks?: string | null;
}) => tenantTransaction(input.organizationId, async (tx) => {
  const application = await tx.collegeApplication.findFirst({
    where: { ...buildAdmissionApplicationUpdateWhere(input), id: input.applicationId },
    select: { id: true, collegeId: true, preference: true, status: { select: { code: true } }, examTypeId: true, examAt: true, examModeId: true, examStatusId: true, examResult: true, remarks: true, examType: { select: { label: true } }, examMode: { select: { label: true } }, examStatus: { select: { code: true, label: true } }, student: { select: { userId: true, lead: { select: { assignedToId: true } } } }, college: { select: { name: true } } },
  });
  if (!application) {
    const candidate = await tx.collegeApplication.findFirst({
      where: { id: input.applicationId, organizationId: input.organizationId, withdrawnAt: null },
      select: { id: true, assignedToId: true, collegeId: true },
    });
    const collegeAccess = candidate
      ? await tx.employeeCollegeAccess.findUnique({
          where: { organizationId_employeeId_collegeId: { organizationId: input.organizationId, employeeId: input.userId, collegeId: candidate.collegeId } },
          select: { collegeId: true },
        })
      : null;
    console.error("admission.exam.update_denied", {
      applicationId: input.applicationId,
      organizationId: input.organizationId,
      userId: input.userId,
      applicationFoundInOrganization: Boolean(candidate),
      assignedToCurrentUser: candidate?.assignedToId === input.userId,
      hasCollegeAccess: Boolean(collegeAccess),
    });
    throw new ApiError(input.isAdmin ? 404 : 403, input.isAdmin ? "NOT_FOUND" : "FORBIDDEN", input.isAdmin ? "Application not found." : "You do not have access to this college application.");
  }
  if (application.status?.code !== "ADMISSION_LETTER_RECEIVED") throw new ApiError(409, "ADMISSION_STEP_LOCKED", "Exam or interview details can be saved after the admission letter is received.");
  if (!input.isAdmin && !input.canAssign) await requireCollegeAccess(tx, input.organizationId, input.userId, application.collegeId);
  const status = await tx.lookupValue.findFirst({ where: { organizationId: input.organizationId, category: "college_application.exam_status", code: input.examStatusCode, isActive: true }, select: { id: true, code: true, label: true } });
  if (!status) throw new ApiError(400, "VALIDATION_ERROR", "The requested exam status is not configured.");
  const examType = input.examTypeId ? await tx.lookupValue.findFirst({ where: { id: input.examTypeId, organizationId: input.organizationId, category: "college_application.exam_type", isActive: true }, select: { label: true } }) : null;
  const examMode = input.examModeId ? await tx.lookupValue.findFirst({ where: { id: input.examModeId, organizationId: input.organizationId, category: "college_application.exam_mode", isActive: true }, select: { label: true } }) : null;
  if ((input.examTypeId && !examType) || (input.examModeId && !examMode)) throw new ApiError(400, "VALIDATION_ERROR", "Choose a valid exam type and mode.");
  const data = { examTypeId: input.examTypeId ?? null, examAt: input.examAt ?? null, examModeId: input.examModeId ?? null, examStatusId: status.id, examResult: input.examResult ?? null, remarks: input.remarks ?? application.remarks };
  await tx.collegeApplication.update({ where: { id: application.id, organizationId: input.organizationId }, data });
  const date = input.examAt ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" }).format(input.examAt) : "Not set";
  const time = input.examAt ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", timeStyle: "short" }).format(input.examAt) : "Not set";
  const studentMessage = `Application to ${application.college.name}: ${examType?.label ?? "Exam/interview type not set"}, ${date} at ${time} IST, ${examMode?.label ?? "mode not set"}, result ${input.examResult?.trim() || "Not set"} (${status.label}).`;
  await tx.collegeApplicationHistory.create({ data: { organizationId: input.organizationId, applicationId: application.id, changedById: input.userId, eventType: "EXAM_UPDATED", previousValue: application.examStatus?.code ?? null, newValue: status.code, studentMessage, internalRemarks: input.remarks ?? null } });
  await tx.auditLog.create({ data: { organizationId: input.organizationId, actorUserId: input.userId, action: "admission.exam_updated", recordType: "CollegeApplication", recordId: application.id, metadata: { examStatus: status.code } } });
  const recipients = await tx.collegeApplication.findFirst({ where: { id: application.id, organizationId: input.organizationId }, select: { student: { select: { userId: true, lead: { select: { assignedToId: true } } } } } });
  const payload = { applicationId: application.id, collegeName: application.college.name, message: studentMessage };
  await notifyPeople(tx, input.organizationId, [recipients?.student.userId, recipients?.student.lead?.assignedToId], "admission.exam_updated", payload);
  return { id: application.id, examStatus: { code: status.code, label: status.label }, updatedBy: { id: input.userId } };
});

export const applicationTravelStatusData = (kind: "invitation" | "visa", statusId: string) => kind === "invitation" ? { invitationStatusId: statusId } : { visaStatusId: statusId };

export const updateApplicationTravelStatus = (input: { organizationId: string; userId: string; isAdmin: boolean; canAssign?: boolean; canUpdateAssignedCollege?: boolean; applicationId: string; kind: "invitation" | "visa"; statusCode: string }) =>
  tenantTransaction(input.organizationId, async (tx) => {
    const application = await tx.collegeApplication.findFirst({ where: { ...buildAdmissionApplicationUpdateWhere(input), id: input.applicationId }, select: { id: true, collegeId: true, assignedToId: true, status: { select: { code: true } }, examStatus: { select: { code: true } }, college: { select: { name: true } }, student: { select: { userId: true, lead: { select: { assignedToId: true } } } }, invitationStatus: { select: { code: true } }, visaStatus: { select: { code: true } } } });
    if (!application) {
      const candidate = await tx.collegeApplication.findFirst({
        where: { id: input.applicationId, organizationId: input.organizationId, withdrawnAt: null },
        select: { id: true, assignedToId: true, collegeId: true },
      });
      const collegeAccess = candidate
        ? await tx.employeeCollegeAccess.findUnique({
            where: { organizationId_employeeId_collegeId: { organizationId: input.organizationId, employeeId: input.userId, collegeId: candidate.collegeId } },
            select: { collegeId: true },
          })
        : null;
      console.error(`admission.${input.kind}.update_denied`, {
        applicationId: input.applicationId,
        organizationId: input.organizationId,
        userId: input.userId,
        applicationFoundInOrganization: Boolean(candidate),
        assignedToCurrentUser: candidate?.assignedToId === input.userId,
        hasCollegeAccess: Boolean(collegeAccess),
      });
      throw new ApiError(404, "NOT_FOUND", "Application not found.");
    }
    if (!input.isAdmin && !input.canAssign) await requireCollegeAccess(tx, input.organizationId, input.userId, application.collegeId);
    if (input.kind === "invitation" && (application.status?.code !== "ADMISSION_LETTER_RECEIVED" || !["COMPLETED", "PASSED", "FAILED", "NOT_REQUIRED"].includes(application.examStatus?.code ?? ""))) throw new ApiError(409, "ADMISSION_STEP_LOCKED", "Invitation status can be updated after the exam or interview is completed.");
    if (input.kind === "visa" && application.invitationStatus?.code !== "RECEIVED") throw new ApiError(409, "ADMISSION_STEP_LOCKED", "Visa status can be updated after the invitation is received.");
    const category = `college_application.${input.kind}_status`;
    const status = await tx.lookupValue.findFirst({ where: { organizationId: input.organizationId, category, code: input.statusCode, isActive: true }, select: { id: true, code: true, label: true } });
    if (!status) throw new ApiError(400, "VALIDATION_ERROR", "Choose a valid status.");
    await tx.collegeApplication.update({ where: { id: application.id, organizationId: input.organizationId }, data: applicationTravelStatusData(input.kind, status.id) });
    await tx.auditLog.create({ data: { organizationId: input.organizationId, actorUserId: input.userId, action: `admission.${input.kind}_status_updated`, recordType: "CollegeApplication", recordId: application.id, metadata: { status: status.code } } });
    const message = `${input.kind === "visa" ? "Visa" : "Invitation"} status for ${application.college.name}: ${status.label}.`;
    await tx.collegeApplicationHistory.create({ data: { organizationId: input.organizationId, applicationId: application.id, changedById: input.userId, eventType: `${input.kind.toUpperCase()}_UPDATED`, newValue: status.code, studentMessage: message } });
    const recipients = [application.student.userId, application.student.lead?.assignedToId].filter((id): id is string => Boolean(id));
    if (recipients.length) await tx.notification.createMany({ data: [...new Set(recipients)].map((userId) => ({ organizationId: input.organizationId, userId, type: `admission.${input.kind}_updated`, payload: { applicationId: application.id, collegeName: application.college.name, message } })) });
    return { id: application.id, status };
  });

export const updateStudentTicket = (input: { organizationId: string; userId: string; studentId: string; isManager: boolean; canUpdateAssignedCollege?: boolean; data: { airline: string; flightNumber: string; fromAirport: string; toAirport: string; departureAt: Date; ticketRef: string; statusCode: string } }) =>
  tenantTransaction(input.organizationId, async (tx) => {
    const student = await tx.student.findFirst({ where: { id: input.studentId, organizationId: input.organizationId, cancelledAt: null, ...REGISTRATION_ELIGIBLE, ...(input.isManager ? {} : { applications: { some: { organizationId: input.organizationId, withdrawnAt: null, ...(input.canUpdateAssignedCollege ? {} : { assignedToId: input.userId }), college: { employeeAccess: { some: { organizationId: input.organizationId, employeeId: input.userId } } } } } }) }, select: { id: true, userId: true, lead: { select: { assignedToId: true } } } });
    if (!student) throw new ApiError(404, "NOT_FOUND", "Student not found.");
    const status = await tx.lookupValue.findFirst({ where: { organizationId: input.organizationId, category: "TICKET_STATUS", code: input.data.statusCode, isActive: true }, select: { id: true, code: true } });
    if (!status) throw new ApiError(400, "VALIDATION_ERROR", "Choose a valid flight status.");
    await tx.student.update({ where: { id: student.id, organizationId: input.organizationId }, data: { airline: input.data.airline, flightNumber: input.data.flightNumber, fromAirport: input.data.fromAirport, toAirport: input.data.toAirport, departureAt: input.data.departureAt, ticketRef: input.data.ticketRef, ticketStatusId: status.id } });
    await tx.auditLog.create({ data: { organizationId: input.organizationId, actorUserId: input.userId, action: "admission.flight_ticket_updated", recordType: "Student", recordId: student.id, metadata: { status: status.code } } });
    const recipients = [student.userId, student.lead?.assignedToId].filter((id): id is string => Boolean(id));
    if (recipients.length) await tx.notification.createMany({ data: [...new Set(recipients)].map((userId) => ({ organizationId: input.organizationId, userId, type: "admission.flight_ticket_updated", payload: { studentId: student.id, message: "Your flight ticket details were updated." } })) });
    return { id: student.id, status: status.code };
  });

export const assignApplicationInTransaction = async (tx: Tx, input: {
  organizationId: string; actorUserId: string; applicationId: string; assigneeId: string;
}) => {
  const application = await tx.collegeApplication.findFirst({ where: { id: input.applicationId, organizationId: input.organizationId, withdrawnAt: null, student: { cancelledAt: null, ...REGISTRATION_ELIGIBLE } }, select: { id: true, collegeId: true, assignedToId: true } });
  if (!application) throw new ApiError(404, "NOT_FOUND", "Eligible application not found.");
  const employee = await tx.user.findFirst({ where: { id: input.assigneeId, organizationId: input.organizationId, status: "ACTIVE", role: "ADMISSION" }, select: { id: true } });
  if (!employee) throw new ApiError(400, "VALIDATION_ERROR", "Choose an active Admission employee.");
  const access = await tx.employeeCollegeAccess.findUnique({ where: { organizationId_employeeId_collegeId: { organizationId: input.organizationId, employeeId: employee.id, collegeId: application.collegeId } }, select: { employeeId: true } });
  if (!access) throw new ApiError(409, "COLLEGE_ACCESS_REQUIRED", "Assign this employee to the college before assigning its application.");
  if (application.assignedToId === employee.id) return application;
  await tx.collegeApplication.update({ where: { id: application.id, organizationId: input.organizationId }, data: { assignedToId: employee.id } });
  await tx.collegeApplicationAssignmentHistory.create({ data: { organizationId: input.organizationId, applicationId: application.id, previousAssigneeId: application.assignedToId, newAssigneeId: employee.id, changedById: input.actorUserId } });
  await tx.auditLog.create({ data: { organizationId: input.organizationId, actorUserId: input.actorUserId, action: application.assignedToId ? "admission.application_reassigned" : "admission.application_assigned", recordType: "CollegeApplication", recordId: application.id, metadata: { from: application.assignedToId, to: employee.id } } });
  await notifyPeople(tx, input.organizationId, [employee.id], "admission.application_assigned", { applicationId: application.id, message: "An application was assigned to you." });
  return { id: application.id, assignedToId: employee.id };
};

export const assignApplication = (input: {
  organizationId: string; actorUserId: string; applicationId: string; assigneeId: string;
}) => tenantTransaction(input.organizationId, (tx) => assignApplicationInTransaction(tx, input));

export const unassignApplicationInTransaction = async (tx: Tx, input: {
  organizationId: string; actorUserId: string; applicationId: string;
}) => {
  const application = await tx.collegeApplication.findFirst({
    where: { id: input.applicationId, organizationId: input.organizationId, withdrawnAt: null, student: { cancelledAt: null, ...REGISTRATION_ELIGIBLE } },
    select: { id: true, assignedToId: true },
  });
  if (!application) throw new ApiError(404, "NOT_FOUND", "Eligible application not found.");
  if (!application.assignedToId) return application;
  const previousAssigneeId = application.assignedToId;
  await tx.collegeApplication.update({ where: { id: application.id, organizationId: input.organizationId }, data: { assignedToId: null } });
  await tx.collegeApplicationAssignmentHistory.create({
    data: { organizationId: input.organizationId, applicationId: application.id, previousAssigneeId, newAssigneeId: null, changedById: input.actorUserId },
  });
  await tx.auditLog.create({
    data: { organizationId: input.organizationId, actorUserId: input.actorUserId, action: "admission.application_unassigned", recordType: "CollegeApplication", recordId: application.id, metadata: { from: previousAssigneeId, to: null } },
  });
  return { id: application.id, assignedToId: null };
};

export const unassignApplication = (input: {
  organizationId: string; actorUserId: string; applicationId: string;
}) => tenantTransaction(input.organizationId, (tx) => unassignApplicationInTransaction(tx, input));

export const withdrawAndReplaceApplication = async (input: {
  organizationId: string; actorUserId: string; applicationId: string; newCollegeId: string;
}) => tenantTransaction(input.organizationId, async (tx) => {
  const old = await tx.collegeApplication.findFirst({ where: { id: input.applicationId, organizationId: input.organizationId, withdrawnAt: null, student: { cancelledAt: null, ...REGISTRATION_ELIGIBLE } }, select: { id: true, studentId: true, collegeId: true, preference: true, statusId: true, status: { select: { code: true, label: true } }, college: { select: { name: true } }, student: { select: { userId: true } } } });
  if (!old) throw new ApiError(404, "NOT_FOUND", "Eligible application not found.");
  const [withdrawn, college] = await Promise.all([
    tx.lookupValue.findFirst({ where: { organizationId: input.organizationId, category: "college_application.status", code: "WITHDRAWN", isActive: true }, select: { id: true, label: true } }),
    tx.college.findFirst({ where: { id: input.newCollegeId, organizationId: input.organizationId, isActive: true }, select: { id: true, name: true } }),
  ]);
  if (!withdrawn) throw new ApiError(500, "CONFIGURATION_ERROR", "Application statuses are not configured.");
  if (!college) throw new ApiError(400, "VALIDATION_ERROR", "Choose an active college in this organization.");
  const existingReplacement = await tx.collegeApplication.findFirst({ where: { organizationId: input.organizationId, studentId: old.studentId, collegeId: college.id, withdrawnAt: null }, select: { id: true } });
  if (existingReplacement) throw new ApiError(409, "APPLICATION_EXISTS", "An active application already exists for the selected college.");
  await tx.collegeApplication.update({ where: { id: old.id, organizationId: input.organizationId }, data: { withdrawnAt: new Date(), statusId: withdrawn.id } });
  await tx.collegeApplicationHistory.create({ data: { organizationId: input.organizationId, applicationId: old.id, changedById: input.actorUserId, eventType: "APPLICATION_WITHDRAWN", previousValue: old.status?.code ?? null, newValue: "WITHDRAWN", studentMessage: `Your application to ${old.college.name} was withdrawn.` } });
  const replacement = await tx.collegeApplication.create({ data: { organizationId: input.organizationId, studentId: old.studentId, collegeId: college.id, preference: old.preference }, select: { id: true, preference: true, collegeId: true } });
  await tx.collegeApplicationHistory.create({ data: { organizationId: input.organizationId, applicationId: replacement.id, changedById: input.actorUserId, eventType: "APPLICATION_CREATED", newValue: "CREATED", studentMessage: `A new application for ${college.name} was created as your ${old.preference === 1 ? "first" : "second"} preference.` } });
  await tx.auditLog.create({ data: { organizationId: input.organizationId, actorUserId: input.actorUserId, action: "admission.application_withdrawn_replaced", recordType: "CollegeApplication", recordId: old.id, metadata: { replacementId: replacement.id, newCollegeId: college.id } } });
  return replacement;
});

export const eligibleApplicationsForStudent = (organizationId: string, studentId: string) =>
  tenantPrisma.collegeApplication.findMany({
    where: { organizationId, studentId, withdrawnAt: null },
    orderBy: { preference: "asc" },
    select: { id: true, preference: true, letterFileKey: true, college: { select: { id: true, name: true } }, status: { select: { code: true, label: true } }, examStatus: { select: { code: true, label: true } }, examAt: true, examResult: true, examType: { select: { label: true } }, examMode: { select: { label: true } } },
  });

export const studentAdmissionUpdates = async (organizationId: string, studentId: string, tx: Tx) => {
  const client = tx;
  const [rows, paymentRows] = await Promise.all([client.collegeApplicationHistory.findMany({
    where: { organizationId, studentMessage: { not: null }, application: { studentId } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 100,
    select: { id: true, eventType: true, studentMessage: true, createdAt: true, application: { select: { college: { select: { name: true } } } } },
  }), client.studentUpdate.findMany({ where: { organizationId, studentId, visibleToStudent: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100, select: { id: true, title: true, message: true, createdAt: true } })]);
  return [...rows.map(studentSafeUpdate), ...paymentRows.map((row) => ({ id: row.id, collegeName: "", event: row.title, message: row.message, createdAt: row.createdAt }))].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 100);
};

export const verifyRegistrationPayment = async (input: {
  organizationId: string; actorUserId: string; paymentId: string; decision: "VERIFIED" | "REJECTED"; remarks?: string;
}) => tenantTransaction(input.organizationId, async (tx) => {
  const payment = await tx.payment.findFirst({ where: { id: input.paymentId, organizationId: input.organizationId, stage: "REGISTRATION", status: "PENDING" }, select: { id: true, studentId: true, status: true, student: { select: { fullName: true, registrationId: true } } } });
  if (!payment) throw new ApiError(404, "NOT_FOUND", "Pending registration payment not found.");
  const alreadyEligible = input.decision === "VERIFIED"
    ? await tx.payment.findFirst({ where: { organizationId: input.organizationId, studentId: payment.studentId, stage: "REGISTRATION", status: "VERIFIED", id: { not: payment.id } }, select: { id: true } })
    : null;
  const updated = await tx.payment.update({ where: { id: payment.id, organizationId: input.organizationId }, data: { status: input.decision, verifiedById: input.decision === "VERIFIED" ? input.actorUserId : null, verifiedAt: input.decision === "VERIFIED" ? new Date() : null, remarks: input.remarks ?? null }, select: { id: true, status: true, verifiedAt: true } });
  await tx.auditLog.create({ data: { organizationId: input.organizationId, actorUserId: input.actorUserId, action: `accounts.registration_payment_${input.decision.toLowerCase()}`, recordType: "Payment", recordId: payment.id, metadata: { studentId: payment.studentId } } });
  if (input.decision === "VERIFIED" && !alreadyEligible) {
    const employees = await tx.user.findMany({ where: { organizationId: input.organizationId, role: "ADMISSION", status: "ACTIVE" }, select: { id: true } });
    if (employees.length) {
      const applications = await tx.collegeApplication.findMany({ where: { organizationId: input.organizationId, studentId: payment.studentId, withdrawnAt: null }, select: { id: true, college: { select: { name: true } } } });
      const payload = { studentId: payment.studentId, registrationId: payment.student.registrationId, paymentId: payment.id, message: `${payment.student.fullName} is eligible for admission processing.`, applications: applications.map(({ id, college }) => ({ id, college: college.name })) };
      await tx.notification.createMany({ data: employees.map(({ id }) => ({ organizationId: input.organizationId, userId: id, type: "admission.student_eligible", payload })) });
    }
  }
  return updated;
});
