import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import { ApiError } from "../../lib/errors.js";
import { exceptRestricted } from "../documents/access.js";
import { findChosenOption, optionSelect, ruleCode, viewOption, withOption, withStatusNames } from "../dropdowns/options.js";
import { assignApplicationSlugs } from "./application-slug.js";
import { calendarDay, visaCountdown } from "./visa-validity.js";
import { istDay, type CustomFieldAnswers } from "@crm/shared";
import { hiddenBuiltInFields } from "../custom-fields/built-in.js";
import { readAnswers, saveAnswers, type ValueActor } from "../custom-fields/values.js";
import { getUserEffectivePermissionScope } from "../../lib/access/effective-permissions.js";

type Tx = Parameters<Parameters<typeof tenantTransaction>[1]>[0];

/**
 * What an Admission officer may open and change: applications of colleges they can access, while the
 * application is assigned to them or to nobody. Assigning an officer hides it from the others.
 */
export const officerApplicationAccess = (organizationId: string, userId: string) => ({
  OR: [{ assignedToId: userId }, { assignedToId: null }],
  college: { employeeAccess: { some: { organizationId, employeeId: userId } } },
});

/** The officers who can take an application of this college. */
const collegeOfficers = (organizationId: string) => ({
  where: { organizationId, employee: { organizationId, status: "ACTIVE" as const, role: "ADMISSION" as const } },
  orderBy: { employee: { name: "asc" as const } },
  select: { employee: { select: { id: true, name: true } } },
});

/** Moves the college's officers onto the application, and only while nobody is assigned. */
const withEligibleOfficers = <C extends { employeeAccess: { employee: { id: string; name: string } }[] }, A extends { assignedToId: string | null; college: C }>(
  application: A,
) => {
  const { employeeAccess, ...college } = application.college;
  return {
    ...application,
    college: college as Omit<C, "employeeAccess">,
    eligibleOfficers: application.assignedToId ? [] : employeeAccess.map(({ employee }) => employee),
  };
};

/** Who should hear about a student's application work: the assigned officer, or every eligible officer until one is assigned. */
export const officerIdsForStudent = async (tx: Tx, organizationId: string, studentId: string) => {
  const applications = await tx.collegeApplication.findMany({
    where: { organizationId, studentId, withdrawnAt: null, student: { cancelledAt: null, ...REGISTRATION_ELIGIBLE } },
    select: { assignedToId: true, college: { select: { employeeAccess: collegeOfficers(organizationId) } } },
  });
  return [...new Set(applications.flatMap(({ assignedToId, college }) =>
    college.employeeAccess.map(({ employee }) => employee.id).filter((id) => !assignedToId || id === assignedToId)))];
};

/** Who hears about a student's visa and luggage: the student, the counsellor, the admins and the student's officers. */
export const studentRecipients = async (tx: Tx, organizationId: string, studentId: string) => {
  const student = await tx.student.findFirst({
    where: { id: studentId, organizationId },
    select: { userId: true, lead: { select: { assignedTo: { select: { id: true, status: true } } } } },
  });
  const admins = await tx.user.findMany({ where: { organizationId, role: "CRM_ORGANIZATION_ADMIN", status: "ACTIVE" }, select: { id: true } });
  const counsellor = student?.lead?.assignedTo;
  return {
    studentUserId: student?.userId ?? null,
    staffIds: [...new Set([
      ...(counsellor?.status === "ACTIVE" ? [counsellor.id] : []),
      ...admins.map(({ id }) => id),
      ...await officerIdsForStudent(tx, organizationId, studentId),
    ])],
  };
};

const REGISTRATION_ELIGIBLE = {
  registrationCompletedAt: { not: null },
};

const STAFF_LETTER_ROLES = ["COUNSELLOR", "CRM_ORGANIZATION_ADMIN"];

/**
 * A letter uploaded from the staff Students page does not record its college. It belongs to an
 * application only when that is the student's sole application and it already existed at upload time.
 * Every other letter is reported as unplaced, never shown under a guessed college.
 */
export const placeStaffLetters = <T extends { fileKey: string | null; createdAt: Date; uploadedBy: { role: string } | null }>(
  applicationId: string,
  studentApplications: readonly { id: string; createdAt: Date; letterFileKey: string | null }[],
  letters: readonly T[],
) => {
  const linkedKeys = new Set(studentApplications.map(({ letterFileKey }) => letterFileKey).filter(Boolean));
  const candidates = letters.filter((letter) =>
    STAFF_LETTER_ROLES.includes(letter.uploadedBy?.role ?? "") && !linkedKeys.has(letter.fileKey));
  const only = studentApplications.length === 1 ? studentApplications[0] : undefined;
  const placed = only?.id === applicationId
    ? candidates.filter((letter) => letter.createdAt >= only.createdAt)
    : [];
  return { placed, hasUnplaced: placed.length < candidates.length };
};

/** Splits staff-issued letters from the student's own documents for the Admission portal. */
export const admissionLettersForApplication = async (organizationId: string, application: { id: string; studentId: string }) => {
  const [studentApplications, letters] = await Promise.all([
    // Withdrawn applications count too: an older letter may belong to one of them.
    tenantPrisma.collegeApplication.findMany({
      where: { organizationId, studentId: application.studentId },
      select: { id: true, createdAt: true, letterFileKey: true },
    }),
    tenantPrisma.studentDocument.findMany({
      where: { organizationId, studentId: application.studentId, docType: { code: "ADMISSION_LETTER" } },
      orderBy: { createdAt: "desc" },
      select: { id: true, fileName: true, fileKey: true, createdAt: true, uploadedBy: { select: { name: true, role: true } } },
    }),
  ]);
  const staffIssued = letters.filter((letter) => letter.uploadedBy?.role !== "STUDENT");
  const { placed, hasUnplaced } = placeStaffLetters(application.id, studentApplications, staffIssued);
  return {
    staffIssuedIds: new Set(staffIssued.map(({ id }) => id)),
    placed: placed.map(({ id, fileName, createdAt, uploadedBy }) => ({ id, fileName, createdAt, uploadedBy: uploadedBy ? { name: uploadedBy.name } : null })),
    hasUnplaced,
  };
};

/** Keeps the newest version of each document type; untyped documents are never treated as replacements. */
export const latestDocumentVersions = <T extends { docTypeId?: string | null; kind?: string; version?: number }>(documents: readonly T[]): T[] => {
  const latest = new Map<string, T>();
  const untyped: T[] = [];
  for (const document of documents) {
    if (!document.docTypeId) { untyped.push(document); continue; }
    const key = `${document.docTypeId}:${document.kind ?? ""}`;
    const current = latest.get(key);
    if (!current || (document.version ?? 0) > (current.version ?? 0)) latest.set(key, document);
  }
  return [...latest.values(), ...untyped];
};

/** Kept under AND, so that the search filter's own OR can never replace it. */
const visibleApplications = (input: { organizationId: string; userId: string; isAdmin: boolean; canAssign?: boolean }) => {
  if (input.isAdmin) return {};
  const own = officerApplicationAccess(input.organizationId, input.userId);
  return {
    AND: [input.canAssign ? { OR: [{ assignedToId: null }, { assignedToId: input.userId, college: own.college }] } : own],
  };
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
  ...visibleApplications(input),
  ...(input.collegeId ? { collegeId: input.collegeId } : {}),
  ...(input.preference ? { preference: input.preference } : {}),
  ...(input.statusCode ? { status: withOption(input.statusCode) } : {}),
  ...(input.examStatusCode ? { examStatus: withOption(input.examStatusCode) } : {}),
  ...(input.search ? {
    OR: [
      {
        student: {
          cancelledAt: null,
          ...REGISTRATION_ELIGIBLE,
          OR: [
            { fullName: { contains: input.search, mode: "insensitive" as const } },
            { registrationId: { contains: input.search, mode: "insensitive" as const } },
            { phone: { contains: input.search } },
          ],
        },
      },
      { college: { name: { contains: input.search, mode: "insensitive" as const } } },
    ],
  } : {}),
});

export const buildAdmissionApplicationUpdateWhere = (input: Parameters<typeof buildAdmissionApplicationWhere>[0]) => ({
  organizationId: input.organizationId,
  withdrawnAt: null,
  student: { cancelledAt: null, ...REGISTRATION_ELIGIBLE },
  ...(input.isAdmin
    ? {}
    : input.canAssign || input.canUpdateAssignedCollege
      ? { college: officerApplicationAccess(input.organizationId, input.userId).college }
      : officerApplicationAccess(input.organizationId, input.userId)),
});

export const buildAdmissionOverviewWhere = (input: { organizationId: string; userId: string; isAdmin: boolean; canAssign?: boolean }) => ({
  organizationId: input.organizationId,
  withdrawnAt: null,
  student: { cancelledAt: null, ...REGISTRATION_ELIGIBLE },
  ...visibleApplications(input),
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
  /** Without it, HIV Reports are left out. */
  canViewHiv?: boolean;
  applicationId: string;
}) => {
  const application = await tenantPrisma.collegeApplication.findFirst({
  where: { ...buildAdmissionApplicationWhere(input), id: input.applicationId },
  select: {
    id: true, slug: true, studentId: true, collegeId: true, preference: true, assignedToId: true,
    status: { select: optionSelect }, letterReceivedAt: true, letterFileKey: true,
    examAt: true, examResult: true, remarks: true,
    examType: { select: { id: true, code: true, label: true } },
    examMode: { select: { id: true, code: true, label: true } },
    examStatus: { select: { id: true, ...optionSelect } },
    invitationStatus: { select: optionSelect }, invitationFileKey: true, invitationEntryDate: true,
    visaStatus: { select: optionSelect }, visaFileKey: true, visaReceivedOn: true,
    college: { select: { id: true, name: true, city: true, country: true, employeeAccess: collegeOfficers(input.organizationId) } },
    assignedTo: { select: { id: true, name: true, email: true } },
    student: {
      select: {
        batchLinks: { where: { cancelledAt: null }, orderBy: { createdAt: "desc" }, take: 1, select: { batch: { select: { id: true, batchNo: true, name: true, destination: true, departureDate: true, flyStatus: true } } } },
        id: true, fullName: true, firstName: true, middleName: true, lastName: true,
        airline: true, flightNumber: true, fromAirport: true, toAirport: true, departureAt: true, ticketRef: true, ticketFileKey: true,
        ticketStatus: { select: optionSelect },
        email: true, phone: true, address: true, gender: true, dob: true,
        registrationId: true, fatherName: true, fatherMobile: true, motherName: true,
        motherMobile: true, district: true, pinCode: true, hsPassYear: true,
        hsMarks: true, neetScore: true, branch: { select: { branchName: true } },
        state: { select: { name: true } }, user: { select: { email: true } },
        lead: { select: { assignedTo: { select: { id: true, name: true, email: true } } } },
        documents: {
          where: exceptRestricted(Boolean(input.canViewHiv)),
          orderBy: { createdAt: "desc" },
          select: {
            id: true, fileName: true, kind: true, mimeType: true, version: true, createdAt: true,
            docType: { select: { label: true, code: true } }, status: { select: { code: true, label: true } }, rejectReason: true, verification: true,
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
  if (!application) return null;
  const { batchLinks, user, ...student } = application.student;
  const { visaReceivedOn, ...details } = withStatusNames(withEligibleOfficers(application));
  const batch = batchLinks[0]?.batch;
  return {
    ...details,
    visa: visaCountdown({
      visaReceived: ruleCode(application.visaStatus) === "RECEIVED",
      visaReceivedOn,
      ticketBooked: ruleCode(student.ticketStatus) === "BOOKED",
      departureAt: student.departureAt,
      batchFlew: batch?.flyStatus === "FLY",
      batchDate: batch?.departureDate ?? null,
    }),
    // Students registered from a lead usually have an email only on their login account.
    student: { ...student, ticketStatus: student.ticketStatus && viewOption(student.ticketStatus), user, email: student.email || user?.email || null, batch: batch ?? null },
  };
};

/** The extra fields an administrator added to the application, with their values. */
export const getApplicationCustomFields = (organizationId: string, applicationId: string) =>
  tenantTransaction(organizationId, (tx) => readAnswers(tx, organizationId, { form: "APPLICATION", applicationId }));

export const saveApplicationCustomFields = async (
  input: ValueActor & { isAdmin: boolean; applicationId: string },
  answers: CustomFieldAnswers,
) => {
  const { organizationId, applicationId } = input;
  const unavailable = () => input.isAdmin
    ? new ApiError(404, "NOT_FOUND", "Application not found.")
    : new ApiError(403, "FORBIDDEN", "You do not have access to this college application.");
  try {
    return await tenantTransaction(organizationId, async (tx) => {
      const application = await tx.collegeApplication.findFirst({
        where: { ...buildAdmissionApplicationUpdateWhere(input), id: applicationId },
        select: { id: true },
      });
      if (!application) throw unavailable();
      await saveAnswers(tx, input, { form: "APPLICATION", applicationId }, answers);
      return readAnswers(tx, organizationId, { form: "APPLICATION", applicationId });
    });
  } catch (error) {
    // The student chose another college in the same moment, which removed this application.
    if ((error as { code?: string }).code === "P2003") throw unavailable();
    throw error;
  }
};

/** Turns a page address into the application it names, for people who may open that application. */
export const findAdmissionApplicationBySlug = (input: {
  organizationId: string; userId: string; isAdmin: boolean; canAssign?: boolean; slug: string;
}) => tenantPrisma.collegeApplication.findFirst({
  where: { ...buildAdmissionApplicationWhere(input), slug: input.slug },
  select: { id: true, slug: true, studentId: true },
});

type AdmissionPortalApplicationInput = {
  organizationId: string;
  userId: string;
  canViewHiv: boolean;
  search?: string;
  collegeId?: string;
  statusCode?: string;
  page: number;
  pageSize: number;
};

/** College and status must match the same application, and only matching applications stay in the row. */
export const filterAdmissionPortalGroups = <G extends {
  student: { fullName: string; registrationId: string; phone: string };
  applications: { status: { code: string; optionCode?: string } | null; college: { id: string; name: string } }[];
}>(groups: readonly G[], filters: { search?: string; collegeId?: string; statusCode?: string }): G[] => {
  const search = filters.search?.trim().toLocaleLowerCase();
  return groups
    .map((group) => ({
      ...group,
      applications: group.applications.filter((application) =>
        (!filters.collegeId || application.college.id === filters.collegeId) &&
        (!filters.statusCode || [application.status?.code ?? "CREATED", application.status?.optionCode].includes(filters.statusCode))),
    }))
    .filter((group) => group.applications.length > 0 && (!search || [
      group.student.fullName,
      group.student.registrationId,
      group.student.phone,
      ...group.applications.map((application) => application.college.name),
    ].some((value) => value?.toLocaleLowerCase().includes(search))));
};

const admissionPortalStudentGroups = async (input: Omit<AdmissionPortalApplicationInput, "page" | "pageSize">) => {
  const rows = await tenantPrisma.collegeApplication.findMany({
    where: buildAdmissionApplicationWhere({
      organizationId: input.organizationId,
      userId: input.userId,
      isAdmin: false,
      canAssign: false,
      canUpdateAssignedCollege: false,
    }),
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      slug: true,
      preference: true,
      updatedAt: true,
      assignedToId: true,
      assignedTo: { select: { id: true, name: true } },
      status: { select: optionSelect },
      examStatus: { select: optionSelect },
      college: { select: { id: true, name: true, employeeAccess: collegeOfficers(input.organizationId) } },
      student: {
        select: {
          id: true,
          fullName: true,
          registrationId: true,
          phone: true,
          documents: { where: exceptRestricted(input.canViewHiv), select: { docTypeId: true, kind: true, version: true, status: { select: { code: true } } } },
        },
      },
    },
  });
  const named = rows.map((row) => withStatusNames(withEligibleOfficers(row)));
  const grouped = new Map<string, { student: typeof rows[number]["student"]; applications: Array<Omit<typeof named[number], "student">> }>();
  for (const { student, ...application } of named) {
    const group = grouped.get(student.id) ?? { student, applications: [] };
    group.applications.push(application);
    grouped.set(student.id, group);
  }
  for (const group of grouped.values())
    group.applications.sort((left, right) => left.preference - right.preference);
  return filterAdmissionPortalGroups([...grouped.values()], input);
};

export const listAdmissionPortalApplications = async (input: AdmissionPortalApplicationInput) => {
  const groups = await admissionPortalStudentGroups(input);
  const start = (input.page - 1) * input.pageSize;
  return { rows: groups.slice(start, start + input.pageSize), total: groups.length };
};

export const summarizeAdmissionPortalGroups = (groups: readonly {
  student: { documents: readonly { docTypeId?: string | null; kind?: string; version?: number; status: { code: string } | null }[] };
  applications: readonly { status: { code: string } | null }[];
}[]) => ({
  totalApplications: groups.length,
  underReview: groups.filter((group) => group.applications.some((application) => application.status?.code === "UNDER_COLLEGE_REVIEW")).length,
  letterReceived: groups.filter((group) => group.applications.some((application) => application.status?.code === "ADMISSION_LETTER_RECEIVED")).length,
  pendingDocs: groups.filter((group) => latestDocumentVersions(group.student.documents).some((document) => ["UPLOADED", "UNDER_REVIEW", "REJECTED", "RE_UPLOAD_REQUIRED"].includes(document.status?.code ?? ""))).length,
});

export const admissionPortalOverview = async (input: { organizationId: string; userId: string; canViewHiv: boolean }) => {
  const groups = await admissionPortalStudentGroups(input);
  return summarizeAdmissionPortalGroups(groups);
};

export const listAssignedAdmissionApplicationsForStudent = (organizationId: string, userId: string, studentId: string) =>
  tenantPrisma.collegeApplication.findMany({
    where: {
      ...buildAdmissionApplicationWhere({ organizationId, userId, isAdmin: false, canAssign: false, canUpdateAssignedCollege: false }),
      studentId,
    },
    orderBy: [{ preference: "asc" }, { id: "asc" }],
    select: { id: true },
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
        id: true, slug: true, preference: true, updatedAt: true, assignedToId: true,
        assignedTo: { select: { id: true, name: true } },
        status: { select: optionSelect },
        examStatus: { select: optionSelect },
        college: { select: { id: true, name: true, employeeAccess: collegeOfficers(input.organizationId) } },
        student: { select: { id: true, fullName: true, registrationId: true, phone: true } },
      },
    }),
    tenantPrisma.collegeApplication.count({ where }),
  ]);
  return { rows: rows.map((row) => withStatusNames(withEligibleOfficers(row))), total };
};

export const admissionOverview = async (input: { organizationId: string; userId: string; isAdmin: boolean; canAssign?: boolean; canUpdateAssignedCollege?: boolean }) => {
  const where = buildAdmissionOverviewWhere(input);
  const [applications, colleges] = await Promise.all([
    tenantPrisma.collegeApplication.findMany({
      where,
      select: {
        id: true, preference: true, assignedToId: true, status: { select: optionSelect },
        examStatus: { select: optionSelect },
        college: { select: { id: true, name: true } },
        student: { select: { id: true, fullName: true, registrationId: true } },
      },
    }),
    input.isAdmin
      ? tenantPrisma.college.findMany({ where: { organizationId: input.organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } })
      : tenantPrisma.college.findMany({ where: { organizationId: input.organizationId, isActive: true, employeeAccess: { some: { organizationId: input.organizationId, employeeId: input.userId } } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const statusCodes = applications.map((application) => ruleCode(application.status) ?? "NOT_APPLIED");
  const examCodes = applications.map((application) => ruleCode(application.examStatus) ?? "PENDING");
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
    applications: applications.map((application) => ({ id: application.id, student: application.student, college: application.college, preference: application.preference, assignedToId: application.assignedToId, status: ruleCode(application.status) ?? "CREATED", examStatus: ruleCode(application.examStatus) ?? "PENDING" })),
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
  statusCode: string; remarks?: string; isAdmissionEmployee?: boolean;
}) => {
  const actor = await applicationActor(tx, input.organizationId, input.userId);
  if (!actor) throw new ApiError(401, "UNAUTHORIZED", "Your session has expired.");
  const application = await tx.collegeApplication.findFirst({
    where: { ...buildAdmissionApplicationUpdateWhere(input), id: input.applicationId },
    select: { id: true, collegeId: true, studentId: true, preference: true, assignedToId: true, statusId: true, status: { select: optionSelect }, letterFileKey: true, college: { select: { name: true } }, student: { select: { userId: true, lead: { select: { assignedToId: true } } } } },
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
  const status = await findChosenOption(tx, input.organizationId, "application-status", { code: input.statusCode }, application.statusId);
  if (!status) throw new ApiError(400, "VALIDATION_ERROR", "The requested application status is not configured.");
  if (ruleCode(status) === "REJECTED" && !input.remarks?.trim())
    throw new ApiError(400, "VALIDATION_ERROR", "Provide a reason when rejecting an application.");
  if (input.isAdmissionEmployee && ruleCode(status) === "APPLIED") {
    if (application.status?.code === status.code)
      throw new ApiError(409, "ALREADY_APPLIED", "This college application has already been applied.");
    // Between two options that both count as Applied nothing is applied again.
    if (!["READY_FOR_SUBMISSION", "APPLIED"].includes(ruleCode(application.status) ?? ""))
      throw new ApiError(409, "APPLICATION_NOT_READY", "This college application is not ready to apply yet.");
  }
  if (ruleCode(status) === "ADMISSION_LETTER_RECEIVED" && !application.letterFileKey)
    throw new ApiError(409, "LETTER_REQUIRED", "Upload the admission letter before setting this status.");
  if (application.statusId === status.id && input.remarks === undefined) return withStatusNames(application);
  await tx.collegeApplication.update({ where: { id: application.id, organizationId: input.organizationId }, data: { statusId: status.id, ...(input.remarks !== undefined ? { remarks: input.remarks } : {}) } });
  await tx.collegeApplicationHistory.create({
    data: { organizationId: input.organizationId, applicationId: application.id, changedById: input.userId, eventType: "APPLICATION_STATUS", previousValue: application.status?.code ?? null, newValue: status.code, studentMessage: `Application to ${application.college.name}: status changed to ${status.label}.`, internalRemarks: input.remarks ?? null },
  });
  await tx.auditLog.create({ data: { organizationId: input.organizationId, actorUserId: input.userId, action: "admission.application_status_updated", recordType: "CollegeApplication", recordId: application.id, metadata: { from: application.status?.code ?? null, to: status.code, reason: input.remarks?.trim() ?? null } } });
  await notifyPeople(tx, input.organizationId, [application.student.userId, application.student.lead?.assignedToId], "admission.application_status_updated", { applicationId: application.id, status: status.code, message: `Application to ${application.college.name}: status changed to ${status.label}.` });
  const { code, label, worksLike } = status;
  return { id: application.id, status: viewOption({ code, label, worksLike }) };
};

export const updateApplicationStatus = (input: {
  organizationId: string; userId: string; isAdmin: boolean; canAssign?: boolean; canUpdateAssignedCollege?: boolean; applicationId: string;
  statusCode: string; remarks?: string; isAdmissionEmployee?: boolean;
}) => tenantTransaction(input.organizationId, (tx) => updateApplicationStatusInTransaction(tx, input));

export const updateApplicationExam = async (input: {
  organizationId: string; userId: string; isAdmin: boolean; canAssign?: boolean; canUpdateAssignedCollege?: boolean; applicationId: string;
  examTypeId?: string | null; examAt?: Date | null; examModeId?: string | null;
  examStatusCode: string; examResult?: string | null; remarks?: string | null; isAdmissionEmployee?: boolean;
}) => tenantTransaction(input.organizationId, async (tx) => {
  const application = await tx.collegeApplication.findFirst({
    where: { ...buildAdmissionApplicationUpdateWhere(input), id: input.applicationId },
    select: { id: true, collegeId: true, preference: true, status: { select: optionSelect }, examTypeId: true, examAt: true, examModeId: true, examStatusId: true, examResult: true, remarks: true, examType: { select: { label: true } }, examMode: { select: { label: true } }, examStatus: { select: { code: true, label: true } }, student: { select: { userId: true, lead: { select: { assignedToId: true } } } }, college: { select: { name: true } } },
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
  if (!input.isAdmissionEmployee && !["APPLIED", "ADMISSION_LETTER_RECEIVED"].includes(ruleCode(application.status) ?? "")) throw new ApiError(409, "ADMISSION_STEP_LOCKED", "Exam or interview details can be saved while the application is Applied, or after the admission letter is received.");
  if (!input.isAdmin && !input.canAssign) await requireCollegeAccess(tx, input.organizationId, input.userId, application.collegeId);
  const status = await findChosenOption(tx, input.organizationId, "exam-status", { code: input.examStatusCode }, application.examStatusId);
  if (!status) throw new ApiError(400, "VALIDATION_ERROR", "The requested exam status is not configured.");
  const examType = input.examTypeId ? await findChosenOption(tx, input.organizationId, "exam-type", { id: input.examTypeId }, application.examTypeId) : null;
  const examMode = input.examModeId ? await findChosenOption(tx, input.organizationId, "exam-mode", { id: input.examModeId }, application.examModeId) : null;
  if ((input.examTypeId && !examType) || (input.examModeId && !examMode)) throw new ApiError(400, "VALIDATION_ERROR", "Choose a valid exam type and mode.");
  // A form without the field cannot know its value, so a hidden result stays.
  const keepsResult = !input.examResult && (await hiddenBuiltInFields(tx, input.organizationId, "APPLICATION")).has("examResult");
  const examResult = keepsResult ? application.examResult : input.examResult ?? null;
  const data = { examTypeId: input.examTypeId ?? null, examAt: input.examAt ?? null, examModeId: input.examModeId ?? null, examStatusId: status.id, examResult, remarks: input.remarks ?? application.remarks };
  await tx.collegeApplication.update({ where: { id: application.id, organizationId: input.organizationId }, data });
  const date = input.examAt ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" }).format(input.examAt) : "Not set";
  const time = input.examAt ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", timeStyle: "short" }).format(input.examAt) : "Not set";
  const studentMessage = `Application to ${application.college.name}: ${examType?.label ?? "Exam/interview type not set"}, ${date} at ${time} IST, ${examMode?.label ?? "mode not set"}, result ${examResult?.trim() || "Not set"} (${status.label}).`;
  await tx.collegeApplicationHistory.create({ data: { organizationId: input.organizationId, applicationId: application.id, changedById: input.userId, eventType: "EXAM_UPDATED", previousValue: application.examStatus?.code ?? null, newValue: status.code, studentMessage, internalRemarks: input.remarks ?? null } });
  await tx.auditLog.create({ data: { organizationId: input.organizationId, actorUserId: input.userId, action: "admission.exam_updated", recordType: "CollegeApplication", recordId: application.id, metadata: { examStatus: status.code } } });
  const recipients = await tx.collegeApplication.findFirst({ where: { id: application.id, organizationId: input.organizationId }, select: { student: { select: { userId: true, lead: { select: { assignedToId: true } } } } } });
  const payload = { applicationId: application.id, collegeName: application.college.name, message: studentMessage };
  await notifyPeople(tx, input.organizationId, [recipients?.student.userId, recipients?.student.lead?.assignedToId], "admission.exam_updated", payload);
  const { code, label, worksLike } = status;
  return { id: application.id, examStatus: viewOption({ code, label, worksLike }), updatedBy: { id: input.userId } };
});

export const applicationTravelStatusData = (kind: "invitation" | "visa", statusId: string) => kind === "invitation" ? { invitationStatusId: statusId } : { visaStatusId: statusId };

/**
 * The entry date of a visa that is saved as Received. Without a date it stays as it is, and a visa that was just received
 * starts today. Another date is another visa, so its alerts start again.
 */
const visaEntryDate = (current: { visaReceivedOn: Date | null; visaStatus: { code: string; worksLike: string | null } | null }, statusCode: string, receivedOn: string | null | undefined) => {
  if (statusCode !== "RECEIVED") return {};
  const today = istDay(new Date());
  if (receivedOn && receivedOn > today) throw new ApiError(400, "VALIDATION_ERROR", "The visa entry date cannot be in the future. Enter the day the visa was received.");
  const stored = current.visaReceivedOn && calendarDay(current.visaReceivedOn);
  const next = receivedOn || (ruleCode(current.visaStatus) === "RECEIVED" && stored) || today;
  return next === stored ? {} : { visaReceivedOn: new Date(next), visaAlertDay: null };
};

export const updateApplicationTravelStatus = (input: { organizationId: string; userId: string; isAdmin: boolean; canAssign?: boolean; canUpdateAssignedCollege?: boolean; applicationId: string; kind: "invitation" | "visa"; statusCode: string; entryDate?: string | null; receivedOn?: string | null; isAdmissionEmployee?: boolean }) =>
  tenantTransaction(input.organizationId, async (tx) => {
    const application = await tx.collegeApplication.findFirst({ where: { ...buildAdmissionApplicationUpdateWhere(input), id: input.applicationId }, select: { id: true, collegeId: true, assignedToId: true, status: { select: optionSelect }, examStatus: { select: optionSelect }, college: { select: { name: true } }, student: { select: { userId: true, lead: { select: { assignedToId: true } } } }, invitationStatusId: true, invitationStatus: { select: optionSelect }, visaStatusId: true, visaStatus: { select: optionSelect }, visaReceivedOn: true } });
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
    if (!input.isAdmissionEmployee && input.kind === "invitation" && (ruleCode(application.status) !== "ADMISSION_LETTER_RECEIVED" || !["COMPLETED", "PASSED", "FAILED", "NOT_REQUIRED"].includes(ruleCode(application.examStatus) ?? ""))) throw new ApiError(409, "ADMISSION_STEP_LOCKED", "Invitation status can be updated after the exam or interview is completed.");
    if (!input.isAdmissionEmployee && input.kind === "visa" && ruleCode(application.invitationStatus) !== "RECEIVED") throw new ApiError(409, "ADMISSION_STEP_LOCKED", "Visa status can be updated after the invitation is received.");
    const status = await findChosenOption(tx, input.organizationId, `${input.kind}-status`, { code: input.statusCode }, application[`${input.kind}StatusId`]);
    if (!status) throw new ApiError(400, "VALIDATION_ERROR", "Choose a valid status.");
    const visaDates = input.kind === "visa" ? visaEntryDate(application, ruleCode(status)!, input.receivedOn) : {};
    // While the field is hidden, an empty date comes from a form that does not show it. The saved one stays.
    const entryDate = input.entryDate === null && (await hiddenBuiltInFields(tx, input.organizationId, "APPLICATION")).has("invitationEntryDate") ? undefined : input.entryDate;
    await tx.collegeApplication.update({ where: { id: application.id, organizationId: input.organizationId }, data: {
      ...applicationTravelStatusData(input.kind, status.id),
      // Undefined leaves the stored value as it is.
      ...(input.kind === "invitation"
        ? { invitationEntryDate: entryDate ? new Date(entryDate) : entryDate }
        : visaDates),
    } });
    await tx.auditLog.create({ data: { organizationId: input.organizationId, actorUserId: input.userId, action: `admission.${input.kind}_status_updated`, recordType: "CollegeApplication", recordId: application.id, metadata: { status: status.code, ...(entryDate === undefined ? {} : { entryDate }), ...(visaDates.visaReceivedOn ? { receivedOn: calendarDay(visaDates.visaReceivedOn) } : {}) } } });
    const message = `${input.kind === "visa" ? "Visa" : "Invitation"} status for ${application.college.name}: ${status.label}.`;
    await tx.collegeApplicationHistory.create({ data: { organizationId: input.organizationId, applicationId: application.id, changedById: input.userId, eventType: `${input.kind.toUpperCase()}_UPDATED`, newValue: status.code, studentMessage: message } });
    const recipients = [application.student.userId, application.student.lead?.assignedToId].filter((id): id is string => Boolean(id));
    if (recipients.length) await tx.notification.createMany({ data: [...new Set(recipients)].map((userId) => ({ organizationId: input.organizationId, userId, type: `admission.${input.kind}_updated`, payload: { applicationId: application.id, collegeName: application.college.name, message } })) });
    return { id: application.id, status: viewOption(status) };
  });

export const updateStudentTicket = (input: { organizationId: string; userId: string; studentId: string; isManager: boolean; canUpdateAssignedCollege?: boolean; data: { airline: string; flightNumber: string; fromAirport: string; toAirport: string; departureAt: Date; ticketRef: string; statusCode: string } }) =>
  tenantTransaction(input.organizationId, async (tx) => {
    const student = await tx.student.findFirst({ where: { id: input.studentId, organizationId: input.organizationId, cancelledAt: null, ...REGISTRATION_ELIGIBLE, ...(input.isManager ? {} : { applications: { some: { organizationId: input.organizationId, withdrawnAt: null, ...(input.canUpdateAssignedCollege ? { college: officerApplicationAccess(input.organizationId, input.userId).college } : officerApplicationAccess(input.organizationId, input.userId)) } } }) }, select: { id: true, userId: true, ticketStatusId: true, lead: { select: { assignedToId: true } } } });
    if (!student) throw new ApiError(404, "NOT_FOUND", "Student not found.");
    const status = await findChosenOption(tx, input.organizationId, "flight-ticket-status", { code: input.data.statusCode }, student.ticketStatusId);
    if (!status) throw new ApiError(400, "VALIDATION_ERROR", "Choose a valid flight status.");
    await tx.student.update({ where: { id: student.id, organizationId: input.organizationId }, data: { airline: input.data.airline, flightNumber: input.data.flightNumber, fromAirport: input.data.fromAirport, toAirport: input.data.toAirport, departureAt: input.data.departureAt, ticketRef: input.data.ticketRef, ticketStatusId: status.id } });
    await tx.auditLog.create({ data: { organizationId: input.organizationId, actorUserId: input.userId, action: "admission.flight_ticket_updated", recordType: "Student", recordId: student.id, metadata: { status: status.code } } });
    const recipients = [student.userId, student.lead?.assignedToId].filter((id): id is string => Boolean(id));
    if (recipients.length) await tx.notification.createMany({ data: [...new Set(recipients)].map((userId) => ({ organizationId: input.organizationId, userId, type: "admission.flight_ticket_updated", payload: { studentId: student.id, status: status.code, message: "Your flight ticket details were updated." } })) });
    return { id: student.id, status: ruleCode(status) };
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
  await assignApplicationSlugs(tx, input.organizationId, old.studentId);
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
