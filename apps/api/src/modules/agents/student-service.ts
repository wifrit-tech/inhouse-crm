import { normalizeLeadEmail, normalizeLeadPhone } from "@crm/shared";
import { z } from "zod";
import type { Prisma as PrismaTypes } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import { createRegisteredStudentAndPaymentInTransaction } from "../leads/import-service.js";
import { assertLookupFieldValue } from "../lookups/field-binding.js";

export type AgentStudentInput = {
  firstName: string;
  middleName?: string | null;
  lastName?: string | null;
  fatherName?: string | null;
  phone: string;
  email?: string | null;
  dob: Date;
  gender?: string | null;
  address?: string | null;
  branchId: string;
  stateId: string;
  agentId: string;
  countryId?: string | null;
  collegeId?: string | null;
  assignedEmployeeId?: string;
};

export type AgentStudentMatch = {
  type: "STUDENT" | "LEAD";
  matchType: "PHONE" | "EMAIL";
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  registrationId?: string;
};

export const agentStudentCreateSchema = z
  .object({
    firstName: z.string().trim().min(1).max(120),
    middleName: z.string().trim().max(120).nullable().optional(),
    lastName: z.string().trim().max(120).nullable().optional(),
    fatherName: z.string().trim().max(200).nullable().optional(),
    phone: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .refine(
        (value) => Boolean(normalizeLeadPhone(value)),
        "Enter a valid mobile number.",
      ),
    email: z
      .string()
      .trim()
      .email()
      .max(254)
      .transform((value) => normalizeLeadEmail(value)!)
      .nullable()
      .optional(),
    dob: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine((value) => {
        const date = new Date(`${value}T00:00:00.000Z`);
        return (
          !Number.isNaN(date.getTime()) &&
          date.toISOString().slice(0, 10) === value
        );
      }, "Enter a valid date of birth.")
      .transform((value) => new Date(`${value}T00:00:00.000Z`)),
    gender: z.string().trim().max(40).nullable().optional(),
    address: z.string().trim().max(1000).nullable().optional(),
    branchId: z.string().trim().min(1).max(128),
    stateId: z.string().trim().min(1).max(128),
    agentId: z.string().trim().min(1).max(128),
    countryId: z.string().trim().min(1).max(128).nullable().optional(),
    collegeId: z.string().trim().min(1).max(128).nullable().optional(),
    assignedEmployeeId: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

type DuplicateCandidate = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  registrationId?: string | null;
};

export const findAgentStudentIdentityMatches = (input: {
  phone: string;
  email?: string | null;
  students: DuplicateCandidate[];
  leads: DuplicateCandidate[];
}): AgentStudentMatch[] => {
  const phone = normalizeLeadPhone(input.phone);
  const email = normalizeLeadEmail(input.email);
  const phoneMatches: AgentStudentMatch[] = [];
  const emailMatches: AgentStudentMatch[] = [];
  for (const [type, records] of [
    ["STUDENT", input.students],
    ["LEAD", input.leads],
  ] as const) {
    for (const record of records) {
      const match = {
        type,
        id: record.id,
        name: record.name,
        phone: record.phone,
        email: record.email,
        matchType: "PHONE" as const,
        ...(record.registrationId
          ? { registrationId: record.registrationId }
          : {}),
      } satisfies AgentStudentMatch;
      if (phone && normalizeLeadPhone(record.phone) === phone)
        phoneMatches.push(match);
      if (email && normalizeLeadEmail(record.email) === email)
        emailMatches.push({ ...match, matchType: "EMAIL" });
    }
  }
  const ordered = [...phoneMatches, ...emailMatches];
  return ordered.filter(
    (match, index) =>
      ordered.findIndex(
        (row) => row.type === match.type && row.id === match.id,
      ) === index,
  );
};

export const agentStudentSnapshots = (
  agent: {
    handledBy: string;
    countryId: string | null;
    collegeId: string | null;
  },
  input: Pick<AgentStudentInput, "countryId" | "collegeId">,
) => ({
  agentHandledBySnapshot: agent.handledBy,
  agentCountryIdSnapshot:
    input.countryId === undefined ? agent.countryId : input.countryId,
  agentCollegeIdSnapshot:
    input.collegeId === undefined ? agent.collegeId : input.collegeId,
});

export const agentStudentReferenceWhere = {
  agent: (organizationId: string, agentId: string) => ({
    id: agentId,
    organizationId,
    isActive: true,
  }),
  branch: (organizationId: string, branchId: string, stateId: string) => ({
    id: branchId,
    organizationId,
    stateId,
    isActive: true,
  }),
  state: (stateId: string) => ({ id: stateId, isActive: true }),
  college: (organizationId: string, collegeId: string) => ({
    id: collegeId,
    organizationId,
    isActive: true,
  }),
  assignee: (organizationId: string, userId: string) => ({
    id: userId,
    organizationId,
    status: "ACTIVE" as const,
    role: "ADMISSION" as const,
  }),
};

export const buildPossibleDuplicateMessage = (matches: AgentStudentMatch[]) =>
  `Possible duplicate found. Review before adding this student: ${matches
    .map(
      (row) =>
        `${row.type.toLowerCase()} ${row.registrationId ? `(${row.registrationId}) ` : ""}${row.name}, mobile ${row.phone ?? "—"}, email ${row.email ?? "—"} [${row.id}]`,
    )
    .join("; ")}`;

export const assertNoAgentStudentDuplicates = (
  matches: AgentStudentMatch[],
) => {
  if (matches.length)
    throw new ApiError(
      409,
      "POSSIBLE_DUPLICATE",
      buildPossibleDuplicateMessage(matches),
    );
};

export const classifyAgentStudentCsvMatches = (
  matches: AgentStudentMatch[],
) => {
  const distinctStudents = new Set(
    matches
      .filter((match) => match.type === "STUDENT")
      .map((match) => match.id),
  );
  const distinctLeads = new Set(
    matches.filter((match) => match.type === "LEAD").map((match) => match.id),
  );
  if (distinctStudents.size + distinctLeads.size > 1)
    return "AMBIGUOUS" as const;
  if (matches.some((match) => match.matchType === "PHONE"))
    return "PHONE" as const;
  return "EMAIL" as const;
};

const studentListSelect = {
  id: true,
  fullName: true,
  firstName: true,
  middleName: true,
  lastName: true,
  fatherName: true,
  phone: true,
  email: true,
  dob: true,
  gender: true,
  address: true,
  registrationId: true,
  createdAt: true,
  agentId: true,
  agentAdmissionAssigneeId: true,
  agentAdmissionRemarks: true,
  status: { select: { id: true, label: true, code: true } },
  agent: { select: { id: true, name: true, company: true } },
  agentAdmissionAssignee: {
    select: { id: true, name: true, role: true, status: true },
  },
  branch: { select: { id: true, branchName: true } },
  state: { select: { id: true, name: true } },
  agentCountrySnapshot: { select: { id: true, name: true } },
  agentCollegeSnapshot: { select: { id: true, name: true } },
  payments: {
    where: { stage: "REGISTRATION" as const },
    select: { id: true, status: true, stage: true },
  },
} as const;

export type AgentStudentViewer = {
  role: string;
  permissionScope?: string;
  userId: string;
};

export const buildAgentStudentWhere = (
  organizationId: string,
  agentId?: string,
  viewer?: AgentStudentViewer,
) => ({
  organizationId,
  agentId: { not: null },
  ...(agentId ? { agentId } : {}),
  ...(viewer?.role === "ADMISSION" &&
  (!viewer.permissionScope || viewer.permissionScope === "NONE")
    ? { agentAdmissionAssigneeId: viewer.userId }
    : {}),
});

export const buildAgentStudentDetailWhere = (
  organizationId: string,
  studentId: string,
  viewer: AgentStudentViewer,
) => ({
  ...buildAgentStudentWhere(organizationId, undefined, viewer),
  id: studentId,
});

export const listAgentStudents = async (
  organizationId: string,
  input: {
    agentId?: string;
    search?: string;
    page: number;
    pageSize: number;
  },
  viewer: AgentStudentViewer,
) => {
  const where = {
    ...buildAgentStudentWhere(organizationId, input.agentId, viewer),
    ...(input.search
      ? {
          OR: [
            {
              fullName: {
                contains: input.search,
                mode: "insensitive" as const,
              },
            },
            { phone: { contains: input.search } },
            {
              registrationId: {
                contains: input.search,
                mode: "insensitive" as const,
              },
            },
          ],
        }
      : {}),
  };
  const [students, total] = await Promise.all([
    tenantPrisma.student.findMany({
      where,
      select: studentListSelect,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
    }),
    tenantPrisma.student.count({ where }),
  ]);
  return {
    students,
    pagination: {
      page: input.page,
      pageSize: input.pageSize,
      total,
      totalPages: Math.ceil(total / input.pageSize),
    },
  };
};

export const getAgentStudent = (
  organizationId: string,
  studentId: string,
  viewer: AgentStudentViewer,
) =>
  tenantPrisma.student.findFirst({
    where: buildAgentStudentDetailWhere(organizationId, studentId, viewer),
    select: studentListSelect,
  });

export const listActiveAdmissionAssignees = (organizationId: string) =>
  tenantPrisma.user.findMany({
    where: { organizationId, role: "ADMISSION", status: "ACTIVE" },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });

export const writeAgentStudentAssignmentAudit = async (
  tx: PrismaTypes.TransactionClient,
  input: {
    organizationId: string;
    studentId: string;
    actorUserId: string;
    oldAssigneeId: string | null;
    newAssigneeId: string;
    reason?: string | null;
    ipAddress?: string;
    userAgent?: string;
  },
) =>
  tx.auditLog.create({
    data: {
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      action: input.oldAssigneeId
        ? "admission.agent_student_reassigned"
        : "admission.agent_student_assigned",
      recordType: "Student",
      recordId: input.studentId,
      metadata: {
        oldAssigneeId: input.oldAssigneeId,
        newAssigneeId: input.newAssigneeId,
        ...(input.reason ? { reason: input.reason } : {}),
      },
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    },
  });

export const reassignAgentStudentInTransaction = async (
  tx: PrismaTypes.TransactionClient,
  input: {
    organizationId: string;
    studentId: string;
    newAssigneeId: string;
    actorUserId: string;
    reason?: string | null;
    ipAddress?: string;
    userAgent?: string;
  },
) => {
  const student = await tx.student.findFirst({
    where: {
      ...buildAgentStudentWhere(input.organizationId),
      id: input.studentId,
    },
    select: { id: true, agentAdmissionAssigneeId: true },
  });
  if (!student)
    throw new ApiError(404, "NOT_FOUND", "Agent Student not found.");
  const assignee = await tx.user.findFirst({
    where: agentStudentReferenceWhere.assignee(
      input.organizationId,
      input.newAssigneeId,
    ),
    select: { id: true },
  });
  if (!assignee)
    throw new ApiError(
      400,
      "INVALID_ASSIGNEE",
      "Choose an active Admission employee in your organization.",
    );
  if (student.agentAdmissionAssigneeId === assignee.id)
    throw new ApiError(
      400,
      "ASSIGNEE_UNCHANGED",
      "Choose a different Admission employee to reassign this student.",
    );
  const updated = await tx.student.update({
    where: { id: student.id, organizationId: input.organizationId },
    data: { agentAdmissionAssigneeId: assignee.id },
    select: studentListSelect,
  });
  await writeAgentStudentAssignmentAudit(tx, {
    organizationId: input.organizationId,
    studentId: student.id,
    actorUserId: input.actorUserId,
    oldAssigneeId: student.agentAdmissionAssigneeId,
    newAssigneeId: assignee.id,
    reason: input.reason,
    ipAddress: input.ipAddress,
    userAgent: input.userAgent,
  });
  return updated;
};

export const reassignAgentStudent = (
  input: Parameters<typeof reassignAgentStudentInTransaction>[1],
) =>
  tenantTransaction(input.organizationId, (tx) =>
    reassignAgentStudentInTransaction(tx, input),
  );

export const createAgentStudent = (input: {
  organizationId: string;
  actorUserId: string;
  ipAddress?: string;
  userAgent?: string;
  data: AgentStudentInput;
}) =>
  tenantTransaction(input.organizationId, async (tx) => {
    return createAgentStudentInTransaction(tx, input);
  });

export const createAgentStudentInTransaction = async (
  tx: PrismaTypes.TransactionClient,
  input: {
    organizationId: string;
    actorUserId: string;
    ipAddress?: string;
    userAgent?: string;
    data: AgentStudentInput;
  },
) => {
  const agent = await tx.agent.findFirst({
    where: agentStudentReferenceWhere.agent(
      input.organizationId,
      input.data.agentId,
    ),
    select: { id: true, handledBy: true, countryId: true, collegeId: true },
  });
  if (!agent)
    throw new ApiError(
      400,
      "AGENT_UNAVAILABLE",
      "Choose an active Agent from your organization.",
    );

  const branch = await tx.branch.findFirst({
    where: agentStudentReferenceWhere.branch(
      input.organizationId,
      input.data.branchId,
      input.data.stateId,
    ),
    select: { id: true },
  });
  if (!branch)
    throw new ApiError(
      400,
      "INVALID_BRANCH_STATE",
      "Choose a Branch that belongs to the selected State.",
    );
  const state = await tx.state.findFirst({
    where: agentStudentReferenceWhere.state(input.data.stateId),
    select: { id: true },
  });
  if (!state)
    throw new ApiError(400, "INVALID_STATE", "Choose an active State.");

  const countryId =
    input.data.countryId === undefined ? agent.countryId : input.data.countryId;
  const collegeId =
    input.data.collegeId === undefined ? agent.collegeId : input.data.collegeId;
  if (
    countryId &&
    !(await tx.country.findFirst({
      where: { id: countryId, isActive: true },
      select: { id: true },
    }))
  )
    throw new ApiError(400, "INVALID_COUNTRY", "Choose an active Country.");
  if (
    collegeId &&
    !(await tx.college.findFirst({
      where: agentStudentReferenceWhere.college(
        input.organizationId,
        collegeId,
      ),
      select: { id: true },
    }))
  )
    throw new ApiError(
      400,
      "INVALID_COLLEGE",
      "Choose an active College from your organization.",
    );

  const assigneeId = input.data.assignedEmployeeId ?? input.actorUserId;
  const assignee = await tx.user.findFirst({
    where: agentStudentReferenceWhere.assignee(
      input.organizationId,
      assigneeId,
    ),
    select: { id: true },
  });
  if (!assignee)
    throw new ApiError(
      400,
      "INVALID_ASSIGNEE",
      "Choose an active Admission employee.",
    );

  await Promise.all(
    [input.data.phone, normalizeLeadEmail(input.data.email)]
      .filter((value): value is string => Boolean(value))
      .sort()
      .map(
        (value) =>
          tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${input.organizationId}:${value}`}, 0))`,
      ),
  );
  const [existingStudents, existingLeads] = await Promise.all([
    tx.student.findMany({
      where: { organizationId: input.organizationId },
      select: {
        id: true,
        fullName: true,
        phone: true,
        email: true,
        registrationId: true,
      },
    }),
    tx.lead.findMany({
      where: { organizationId: input.organizationId, deletedAt: null },
      select: {
        id: true,
        name: true,
        phone: true,
        normalizedPhone: true,
        email: true,
      },
    }),
  ]);
  const matches = findAgentStudentIdentityMatches({
    phone: input.data.phone,
    email: input.data.email,
    students: existingStudents.map((student) => ({
      ...student,
      name: student.fullName,
    })),
    leads: existingLeads.map((lead) => ({
      id: lead.id,
      name: lead.name,
      phone: lead.normalizedPhone || lead.phone,
      email: lead.email,
    })),
  });
  assertNoAgentStudentDuplicates(matches);

  let userId: string | undefined;
  const email = normalizeLeadEmail(input.data.email);
  if (email) {
    const existingUser = await tx.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true, organizationId: true, role: true },
    });
    if (
      existingUser &&
      (existingUser.organizationId !== input.organizationId ||
        existingUser.role !== "STUDENT")
    )
      throw new ApiError(
        409,
        "EMAIL_UNAVAILABLE",
        "This email is already used by an account and cannot be assigned to this student.",
      );
    if (existingUser) userId = existingUser.id;
    else {
      const studentUser = await tx.user.create({
        data: {
          organizationId: input.organizationId,
          email,
          name: [
            input.data.firstName,
            input.data.middleName,
            input.data.lastName,
          ]
            .filter(Boolean)
            .join(" "),
          role: "STUDENT",
          customRoleId: null,
          status: "ACTIVE",
          passwordHash: null,
        },
        select: { id: true },
      });
      userId = studentUser.id;
    }
  }

  const fullName = [
    input.data.firstName,
    input.data.middleName,
    input.data.lastName,
  ]
    .filter(Boolean)
    .join(" ");
  const snapshots = agentStudentSnapshots(agent, { countryId, collegeId });
  const { student, payment } =
    await createRegisteredStudentAndPaymentInTransaction(tx, {
      organizationId: input.organizationId,
      userId,
      fullName,
      firstName: input.data.firstName,
      middleName: input.data.middleName,
      lastName: input.data.lastName,
      fatherName: input.data.fatherName,
      dob: input.data.dob,
      gender: input.data.gender,
      address: input.data.address,
      phone: input.data.phone,
      email,
      branchId: branch.id,
      stateId: input.data.stateId,
      agentId: agent.id,
      agentAdmissionAssigneeId: assignee.id,
      ...snapshots,
    });
  await tx.auditLog.create({
    data: {
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      action: "admission.agent_student_created",
      recordType: "Student",
      recordId: student.id,
      metadata: {
        agentId: agent.id,
        oldAssigneeId: null,
        newAssigneeId: assignee.id,
        registrationPaymentId: payment.id,
      },
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    },
  });
  await writeAgentStudentAssignmentAudit(tx, {
    organizationId: input.organizationId,
    studentId: student.id,
    actorUserId: input.actorUserId,
    oldAssigneeId: null,
    newAssigneeId: assignee.id,
    ipAddress: input.ipAddress,
    userAgent: input.userAgent,
  });
  return {
    studentId: student.id,
    registrationId: student.registrationId,
    paymentId: payment.id,
    paymentStatus: payment.status,
  };
};

export const isAgentStudentReadAllowed = (
  role: string,
  permissionScope: string | undefined,
) => role === "CRM_ORGANIZATION_ADMIN" || role === "ADMISSION";

export const requireAgentStudentReadAccess = (
  role: string,
  permissionScope: string | undefined,
) => {
  if (!isAgentStudentReadAllowed(role, permissionScope))
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Agent student access requires agents:manage or Organization Admin read access.",
    );
};

export const getAgentStudentAssigneeState = (
  assignee: { role: string; status: string } | null,
) =>
  !assignee
    ? "UNASSIGNED"
    : assignee.role !== "ADMISSION" || assignee.status !== "ACTIVE"
      ? "INACTIVE"
      : "ACTIVE";

export const buildAgentStudentStatusEligibilityWhere = (
  organizationId: string,
  studentId: string,
) => ({
  ...buildAgentStudentWhere(organizationId),
  id: studentId,
  cancelledAt: null,
  payments: {
    some: { stage: "REGISTRATION" as const, status: "VERIFIED" as const },
  },
});

export const requireAgentStudentStatusAccess = (input: {
  role: string;
  permissionScope?: string;
  userId: string;
  assignedEmployeeId: string | null;
}) => {
  if (
    input.role === "ADMISSION" &&
    input.permissionScope &&
    input.permissionScope !== "NONE"
  )
    return;
  if (input.role === "ADMISSION" && input.assignedEmployeeId === input.userId)
    return;
  throw new ApiError(
    input.role === "CRM_ORGANIZATION_ADMIN" ? 403 : 404,
    input.role === "CRM_ORGANIZATION_ADMIN" ? "FORBIDDEN" : "NOT_FOUND",
    input.role === "CRM_ORGANIZATION_ADMIN"
      ? "Organization Admin cannot update Agent Student admission status."
      : "Agent Student not found.",
  );
};

export const updateAgentStudentStatusInTransaction = async (
  tx: PrismaTypes.TransactionClient,
  input: {
    organizationId: string;
    studentId: string;
    userId: string;
    role: string;
    permissionScope?: string;
    statusId: string;
    remarks?: string | null;
  },
) => {
  const student = await tx.student.findFirst({
    where: {
      ...buildAgentStudentWhere(input.organizationId),
      id: input.studentId,
    },
    select: {
      id: true,
      statusId: true,
      agentAdmissionAssigneeId: true,
      cancelledAt: true,
      payments: {
        where: { stage: "REGISTRATION", status: "VERIFIED" },
        select: { id: true },
        take: 1,
      },
    },
  });
  if (!student)
    throw new ApiError(404, "NOT_FOUND", "Agent Student not found.");
  requireAgentStudentStatusAccess({
    role: input.role,
    permissionScope: input.permissionScope,
    userId: input.userId,
    assignedEmployeeId: student.agentAdmissionAssigneeId,
  });
  if (student.cancelledAt || !student.payments.length)
    throw new ApiError(
      409,
      "REGISTRATION_NOT_ELIGIBLE",
      "Admission status can be updated after registration is active and its payment is verified.",
    );
  await assertLookupFieldValue(tx as never, input.organizationId, {
    fieldKey: "student.status",
    value: input.statusId,
    currentValue: student.statusId,
    present: true,
  });
  const updated = await tx.student.update({
    where: { id: student.id, organizationId: input.organizationId },
    data: {
      statusId: input.statusId,
      ...(input.remarks !== undefined
        ? { agentAdmissionRemarks: input.remarks }
        : {}),
    },
    select: {
      id: true,
      statusId: true,
      agentAdmissionRemarks: true,
      status: { select: { id: true, label: true, code: true } },
    },
  });
  await tx.auditLog.create({
    data: {
      organizationId: input.organizationId,
      actorUserId: input.userId,
      action: "admission.agent_student_status_updated",
      recordType: "Student",
      recordId: student.id,
      metadata: { fromStatusId: student.statusId, toStatusId: input.statusId },
    },
  });
  return updated;
};

export const updateAgentStudentStatus = (
  input: Parameters<typeof updateAgentStudentStatusInTransaction>[1],
) =>
  tenantTransaction(input.organizationId, (tx) =>
    updateAgentStudentStatusInTransaction(tx, input),
  );

export const resolveAgentStudentCsvReferences = async (
  tx: PrismaTypes.TransactionClient,
  input: {
    organizationId: string;
    agentId: string;
    branchValue: string;
    stateValue: string;
    countryValue?: string;
    collegeValue?: string;
  },
) => {
  const agentMatches = await tx.agent.findMany({
    where: {
      organizationId: input.organizationId,
      isActive: true,
      OR: [
        { id: input.agentId },
        { name: { equals: input.agentId, mode: "insensitive" } },
      ],
    },
    select: { id: true, countryId: true, collegeId: true },
    take: 2,
  });
  if (agentMatches.length !== 1)
    throw new ApiError(
      400,
      "INVALID_AGENT",
      "Agent is unknown, inactive, ambiguous, or outside this organization.",
    );
  const agent = agentMatches[0]!;
  const state = await tx.state.findFirst({
    where: {
      isActive: true,
      OR: [
        { id: input.stateValue },
        { name: { equals: input.stateValue, mode: "insensitive" } },
      ],
    },
    select: { id: true },
  });
  if (!state)
    throw new ApiError(400, "INVALID_STATE", "State is unknown or inactive.");
  const branch = await tx.branch.findFirst({
    where: {
      organizationId: input.organizationId,
      stateId: state.id,
      isActive: true,
      OR: [
        { id: input.branchValue },
        { branchName: { equals: input.branchValue, mode: "insensitive" } },
      ],
    },
    select: { id: true },
  });
  if (!branch)
    throw new ApiError(
      400,
      "INVALID_BRANCH",
      "Branch is unknown, inactive, or not in the selected State and organization.",
    );
  let countryId = agent.countryId;
  if (input.countryValue?.trim()) {
    const country = await tx.country.findFirst({
      where: {
        isActive: true,
        OR: [
          { id: input.countryValue.trim() },
          { name: { equals: input.countryValue.trim(), mode: "insensitive" } },
        ],
      },
      select: { id: true },
    });
    if (!country)
      throw new ApiError(
        400,
        "INVALID_COUNTRY",
        "Country is unknown or inactive.",
      );
    countryId = country.id;
  }
  let collegeId = agent.collegeId;
  if (input.collegeValue?.trim()) {
    const college = await tx.college.findFirst({
      where: {
        organizationId: input.organizationId,
        isActive: true,
        name: { equals: input.collegeValue.trim(), mode: "insensitive" },
      },
      select: { id: true },
    });
    if (!college)
      throw new ApiError(
        400,
        "INVALID_COLLEGE",
        "College is unknown, inactive, or outside this organization.",
      );
    collegeId = college.id;
  }
  return {
    agentId: agent.id,
    branchId: branch.id,
    stateId: state.id,
    countryId,
    collegeId,
  };
};

export const mapAgentStudentCsvRowToInput = (
  values: Record<string, string>,
  references: {
    agentId: string;
    branchId: string;
    stateId: string;
    countryId: string | null;
    collegeId: string | null;
  },
) => {
  const parsed = agentStudentCreateSchema.safeParse({
    firstName: values.firstname?.trim(),
    middleName: values.middlename?.trim() || null,
    lastName: values.lastname?.trim() || null,
    fatherName: values.fathername?.trim() || null,
    phone: values.phone?.trim(),
    email: values.email?.trim() || undefined,
    dob: values.dob?.trim(),
    gender: values.gender?.trim() || null,
    address: values.address?.trim() || null,
    branchId: references.branchId,
    stateId: references.stateId,
    agentId: references.agentId,
    countryId: references.countryId,
    collegeId: references.collegeId,
  });
  if (!parsed.success)
    throw new ApiError(
      400,
      "INVALID_ROW",
      "Required student fields are missing or invalid.",
      parsed.error.issues,
    );
  return parsed.data;
};

export const requireAgentStudentCreateAccess = (
  role: string,
  permissionScope: string | undefined,
) => {
  requireAgentStudentManageAccess(role, permissionScope);
};

export const requireAgentStudentManageAccess = (
  role: string,
  permissionScope: string | undefined,
) => {
  if (role !== "ADMISSION" || !permissionScope || permissionScope === "NONE")
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Only Admission users with agents:manage can manage Agent Student assignments.",
    );
};

export type AgentStudentTransaction = PrismaTypes.TransactionClient;
