import { randomUUID } from "node:crypto";
import { tenantTransaction } from "../../lib/prisma.js";
import { ApiError } from "../../lib/errors.js";
import { assignApplicationSlugs } from "../admissions/application-slug.js";
import { officerIdsForStudent, studentAdmissionUpdates } from "../admissions/service.js";
import {
  hasOpenPaymentLink,
  lockStudentPayments,
  paymentLinkSelect,
  toPublicPaymentLink,
} from "../payments/link-service.js";
import {
  handoffToAdmission,
  isListedPayment,
  MIN_PAYMENT_AMOUNT,
  notifyRole,
} from "../payments/service.js";
import {
  destroyCloudinaryStudentDocument,
  getCloudinaryDocumentExtension,
  uploadStudentDocumentToCloudinary,
  type CloudinaryDocumentMetadata,
} from "./cloudinary-storage.js";
import { removeStoredFile, storeStudentFile } from "./stored-file.js";
import { MAX_PAYMENT_PROOF_BYTES, type ParsedUpload } from "./upload.js";

type Tx = Parameters<Parameters<typeof tenantTransaction>[1]>[0];

const studentForUser = async (tx: Tx, organizationId: string, userId: string) =>
  tx.student.findFirst({
    where: { organizationId, userId },
    select: { id: true, organizationId: true, userId: true },
  });

export const studentAdmissionFileWhere = (organizationId: string, studentId: string, applicationId: string) => ({ id: applicationId, organizationId, studentId, withdrawnAt: null });
export const studentFlightFileWhere = (organizationId: string, userId: string) => ({ organizationId, userId });

export const requireStudent = async (
  tx: Tx,
  organizationId: string,
  userId: string,
) => {
  const student = await studentForUser(tx, organizationId, userId);
  if (!student)
    throw new ApiError(
      403,
      "NOT_A_STUDENT",
      "This page is for students. Sign in with a student account.",
    );
  return student;
};

const collegeOptions = (tx: Tx, organizationId: string) =>
  tx.college.findMany({
    where: { organizationId, isActive: true },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      city: true,
      country: true,
      countryId: true,
    },
  });

/** An application that reached any of these has been sent to the college, whatever happened later. */
const SUBMITTED_STATUSES = ["APPLIED", "UNDER_COLLEGE_REVIEW", "ADMISSION_LETTER_RECEIVED"];

const preferencesForStudent = (
  tx: Tx,
  organizationId: string,
  studentId: string,
) =>
  tx.collegeApplication.findMany({
    where: { organizationId, studentId, withdrawnAt: null },
    orderBy: { preference: "asc" },
    select: {
      id: true,
      preference: true,
      collegeId: true,
      college: {
        select: {
          id: true,
          name: true,
          city: true,
          country: true,
          countryId: true,
        },
      },
      status: { select: { code: true, label: true } },
      _count: { select: { histories: { where: { eventType: { in: ["APPLICATION_STATUS", "ADMISSION_LETTER_RECEIVED"] }, newValue: { in: SUBMITTED_STATUSES } } } } },
      histories: { where: { eventType: "APPLICATION_STATUS" }, orderBy: { createdAt: "desc" }, take: 1, select: { studentMessage: true } },
      examStatus: { select: { code: true, label: true } },
      examType: { select: { label: true } },
      examMode: { select: { label: true } },
      examAt: true,
      examResult: true,
      letterFileKey: true,
      letterReceivedAt: true,
      invitationStatus: { select: { code: true, label: true } }, invitationFileKey: true,
      visaStatus: { select: { code: true, label: true } }, visaFileKey: true,
    },
  });

const documentsForStudent = (
  tx: Tx,
  organizationId: string,
  studentId: string,
) =>
  tx.studentDocument.findMany({
    where: { organizationId, studentId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      fileName: true,
      kind: true,
      mimeType: true,
      sizeBytes: true,
      version: true,
      createdAt: true,
      status: { select: { label: true, code: true } },
      docType: { select: { id: true, code: true, label: true, isRequired: true } },
      rejectReason: true,
    },
  });

const paymentsForStudent = (
  tx: Tx,
  organizationId: string,
  studentId: string,
) =>
  tx.payment.findMany({
    where: { organizationId, studentId },
    orderBy: [{ stage: "asc" }, { attemptNo: "desc" }],
    select: {
      id: true,
      stage: true,
      amount: true,
      amountPaid: true,
      paidOn: true,
      utr: true,
      attemptNo: true,
      status: true,
      remarks: true,
      verifiedAt: true,
      createdAt: true,
      proofFileKey: true,
    },
  });

const mapDocument = (
  document: Awaited<ReturnType<typeof documentsForStudent>>[number],
  internal = false,
) => ({
  id: document.id,
  fileName: document.fileName,
  kind: document.kind,
  mimeType: document.mimeType,
  sizeBytes: document.sizeBytes,
  version: document.version,
  status: document.status?.label ?? null,
  ...(internal
    ? {
        statusCode: document.status?.code ?? null,
        docType: document.docType,
        rejectReason: document.rejectReason,
      }
    : {}),
  createdAt: document.createdAt,
  fileUrl: `/api/student/me/documents/${document.id}/file`,
});

const mapPayment = (
  payment: Awaited<ReturnType<typeof paymentsForStudent>>[number],
) => ({
  id: payment.id,
  stage: payment.stage,
  amount: Number(payment.amount),
  amountPaid: payment.amountPaid === null ? null : Number(payment.amountPaid),
  paidOn: payment.paidOn,
  utr: payment.utr,
  attemptNo: payment.attemptNo,
  status: payment.status,
  // On a verified payment the remarks are Accounts' own note, for example about a different amount.
  remarks: payment.status === "REJECTED" ? payment.remarks : null,
  verifiedAt: payment.verifiedAt,
  createdAt: payment.createdAt,
  hasProof: Boolean(payment.proofFileKey),
  proofUrl: payment.proofFileKey
    ? `/api/student/me/payments/${payment.id}/proof`
    : null,
});

export const paymentProofResubmissionData = (input: {
  amount: number;
  paidOn: Date;
  utr: string | null;
  proofFileKey: string;
}) => ({
  ...input,
  status: "PENDING" as const,
  remarks: null,
  rejectionReason: null,
  amountPaid: null,
  verifiedById: null,
  verifiedAt: null,
});

export const getStudentPortal = (organizationId: string, userId: string) =>
  tenantTransaction(organizationId, async (tx) => {
    const organization = await tx.organization.findFirst({
      where: { id: organizationId },
      select: { workspaceType: true },
    });
    const internal = organization?.workspaceType === "INTERNAL";
    const student = await studentForUser(tx, organizationId, userId);
    const colleges = await collegeOptions(tx, organizationId);
    const [countries, states, documentTypes] = internal
      ? await Promise.all([
          tx.country.findMany({
            where: { isActive: true },
            orderBy: { name: "asc" },
            select: { id: true, name: true, isoCode: true },
          }),
          tx.state.findMany({
            where: { isActive: true },
            orderBy: { name: "asc" },
            select: { id: true, name: true, countryId: true },
          }),
          tx.lookupValue.findMany({
            where: {
              organizationId,
              category: "student_document_type",
              isActive: true,
            },
            orderBy: { sortOrder: "asc" },
            select: { id: true, code: true, label: true, isRequired: true },
          }),
        ])
      : [undefined, undefined, undefined];
    if (!student)
      return {
        isStudent: false as const,
        colleges: internal
          ? colleges
          : colleges.map(({ countryId: _countryId, ...college }) => college),
        ...(internal ? { countries, states, documentTypes } : {}),
      };

    const profile = await tx.student.findFirst({
      where: { id: student.id, organizationId },
      select: {
        id: true,
        fullName: true,
        firstName: true,
        middleName: true,
        lastName: true,
        photoFileKey: true,
        fatherName: true,
        fatherMobile: true,
        motherName: true,
        motherMobile: true,
        district: true,
        pinCode: true,
        hsPassYear: true,
        hsMarks: true,
        neetScore: true,
        declarationAcceptedAt: true,
        email: true,
        phone: true,
        address: true,
        gender: true,
        dob: true,
        registrationNo: true,
        registrationId: true,
        airline: true, flightNumber: true, fromAirport: true, toAirport: true, departureAt: true, ticketRef: true,
        ticketStatus: { select: { code: true, label: true } }, ticketFileKey: true,
        batchLinks: {
          where: { cancelledAt: null },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            status: { select: { code: true, label: true } },
            batch: { select: { name: true, status: { select: { code: true, label: true } } } },
          },
        },
        createdAt: true,
        branch: { select: { branchName: true } },
        state: { select: { id: true, name: true } },
        user: { select: { email: true } },
        lead: {
          select: {
            assignedTo: {
              select: { id: true, name: true, email: true, phone: true },
            },
          },
        },
        status: { select: { label: true, code: true } },
      },
    });
    if (!profile)
      throw new ApiError(404, "NOT_FOUND", "Student profile was not found.");

    const [preferences, documents, payments, paymentLink, updates] = await Promise.all([
      preferencesForStudent(tx, organizationId, student.id),
      documentsForStudent(tx, organizationId, student.id),
      paymentsForStudent(tx, organizationId, student.id),
      tx.paymentLink.findFirst({
        where: { organizationId, studentId: student.id, status: "ACTIVE" },
        select: paymentLinkSelect,
      }),
      studentAdmissionUpdates(organizationId, student.id, tx),
    ]);

    const basicProfile = {
      id: profile.id,
      fullName: profile.fullName,
      email: internal
        ? (profile.email ?? profile.user?.email ?? null)
        : profile.email,
      phone: profile.phone,
      address: profile.address,
      gender: profile.gender,
      dob: profile.dob,
      registrationNo: profile.registrationNo,
      registrationId: profile.registrationId,
      createdAt: profile.createdAt,
      branch: profile.branch,
      state: profile.state,
      status: profile.status?.label ?? null,
    };
    const studentPreferences = preferences.map(
      ({ letterFileKey, invitationFileKey, visaFileKey, _count, ...preference }) => ({
        ...preference,
        isSubmitted: _count.histories > 0 || SUBMITTED_STATUSES.includes(preference.status?.code ?? ""),
        statusReason: preference.histories[0]?.studentMessage ?? null,
        letterFileUrl: letterFileKey ? `/api/student/me/admissions/${encodeURIComponent(preference.id)}/letter/file` : null,
        hasLetter: Boolean(letterFileKey),
        invitationFileUrl: invitationFileKey ? `/api/student/me/admissions/${encodeURIComponent(preference.id)}/invitation/file` : null,
        visaFileUrl: visaFileKey ? `/api/student/me/admissions/${encodeURIComponent(preference.id)}/visa/file` : null,
        hasInvitationFile: Boolean(invitationFileKey), hasVisaFile: Boolean(visaFileKey),
      }),
    );
    return {
      isStudent: true as const,
      profile: {
        ...basicProfile,
        flightTicket: { airline: profile.airline, flightNumber: profile.flightNumber, fromAirport: profile.fromAirport, toAirport: profile.toAirport, departureAt: profile.departureAt, reference: profile.ticketRef, status: profile.ticketStatus, fileUrl: profile.ticketFileKey ? "/api/student/me/flight-ticket/file" : null },
        batch: profile.batchLinks[0] ? { name: profile.batchLinks[0].batch.name, status: profile.batchLinks[0].status ?? profile.batchLinks[0].batch.status } : null,
        ...(internal
          ? {
              firstName: profile.firstName,
              middleName: profile.middleName,
              lastName: profile.lastName,
              phone: profile.phone,
              photoFileKey: profile.photoFileKey,
              fatherName: profile.fatherName,
              fatherMobile: profile.fatherMobile,
              motherName: profile.motherName,
              motherMobile: profile.motherMobile,
              district: profile.district,
              pinCode: profile.pinCode,
              hsPassYear: profile.hsPassYear,
              hsMarks: profile.hsMarks,
              neetScore: profile.neetScore,
              declarationAcceptedAt: profile.declarationAcceptedAt,
            }
          : {}),
      },
      colleges: internal
        ? colleges
        : colleges.map(({ countryId: _countryId, ...college }) => college),
      ...(internal
        ? {
            countries,
            states,
            documentTypes,
            counsellor: profile.lead?.assignedTo ?? null,
          }
        : {}),
      preferences: internal
        ? studentPreferences
        : studentPreferences.map(({ college, ...preference }) => ({
            ...preference,
            college: college
              ? (({ countryId: _countryId, ...value }) => value)(college)
              : null,
          })),
      documents: documents.map((document) => mapDocument(document, internal)),
      payments: payments.filter(isListedPayment).map(mapPayment),
      paymentLink: paymentLink ? toPublicPaymentLink(paymentLink) : null,
      registrationConfirmed: payments.some((payment) => payment.stage === "REGISTRATION" && payment.status === "VERIFIED"),
      updates: internal ? updates : [],
    };
  });

/** A student who paid before choosing a college reaches Admission as soon as they choose one. */
const saveCollegeChoice = async (
  tx: Tx,
  organizationId: string,
  student: { id: string; userId: string | null },
  collegeIds: string[],
) => {
  const changed = await reconcileStudentCollegeApplications(tx, organizationId, student.id, collegeIds);
  if (!changed) return;
  const paid = await tx.payment.findFirst({
    where: { organizationId, studentId: student.id, stage: "REGISTRATION", status: "VERIFIED" },
    select: { id: true },
  });
  if (paid)
    await handoffToAdmission(tx, { organizationId, studentId: student.id, actorUserId: student.userId });
};

export const savePreferences = (
  organizationId: string,
  userId: string,
  collegeIds: string[],
) =>
  tenantTransaction(organizationId, async (tx) => {
    if (
      collegeIds.length < 1 ||
      collegeIds.length > 2 ||
      new Set(collegeIds).size !== collegeIds.length
    )
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Choose one or two different colleges for your preferences.",
      );
    const student = await requireStudent(tx, organizationId, userId);
    const colleges = await tx.college.findMany({
      where: {
        organizationId,
        isActive: true,
        id: { in: collegeIds },
      },
      select: { id: true },
    });
    if (colleges.length !== collegeIds.length)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Selected colleges must be active in your organization.",
      );

    await saveCollegeChoice(tx, organizationId, student, collegeIds);
    return preferencesForStudent(tx, organizationId, student.id);
  });

type ExistingPreference = {
  id: string;
  collegeId: string;
  preference: number;
  assignedToId: string | null;
  statusId: string | null;
  letterFileKey: string | null;
  letterReceivedAt: Date | null;
  examTypeId: string | null;
  examAt: Date | null;
  examModeId: string | null;
  examStatusId: string | null;
  examResult: string | null;
  invitationStatusId: string | null;
  visaStatusId: string | null;
  histories: Array<{ id: string }>;
  assignmentHistory: Array<{ id: string }>;
};

export const preferenceHasProcessing = (application: ExistingPreference) =>
  Boolean(
    application.assignedToId ||
    application.statusId ||
    application.letterFileKey ||
    application.letterReceivedAt ||
    application.examTypeId ||
    application.examAt ||
    application.examModeId ||
    application.examStatusId ||
    application.examResult ||
    application.invitationStatusId ||
    application.visaStatusId ||
    application.histories.length ||
    application.assignmentHistory.length,
  );

export const reconcileStudentCollegeApplications = async (
  tx: Tx,
  organizationId: string,
  studentId: string,
  collegeIds: string[],
) => {
  const existing = (await tx.collegeApplication.findMany({
    where: { organizationId, studentId, withdrawnAt: null },
    orderBy: { preference: "asc" },
    select: {
      id: true,
      collegeId: true,
      preference: true,
      assignedToId: true,
      statusId: true,
      letterFileKey: true,
      letterReceivedAt: true,
      examTypeId: true,
      examAt: true,
      examModeId: true,
      examStatusId: true,
      examResult: true,
      invitationStatusId: true,
      visaStatusId: true,
      histories: { take: 1, select: { id: true } },
      assignmentHistory: { take: 1, select: { id: true } },
    },
  })) as ExistingPreference[];
  const desired = collegeIds.map((collegeId, index) => ({
    collegeId,
    preference: index + 1,
  }));
  if (
    existing.length === desired.length &&
    existing.every(
      (application, index) =>
        application.collegeId === desired[index]?.collegeId &&
        application.preference === desired[index]?.preference,
    )
  )
    return false;

  for (const application of existing) {
    if (!preferenceHasProcessing(application)) continue;
    const next = desired.find(
      (item) => item.collegeId === application.collegeId,
    );
    if (!next || next.preference !== application.preference)
      throw new ApiError(
        409,
        "PREFERENCE_LOCKED",
        "An application already being processed cannot be changed. Please contact your Admission Department.",
      );
  }

  const desiredByCollege = new Map(desired.map((item) => [item.collegeId, item]));
  const preserved = existing.filter(
    (application) =>
      preferenceHasProcessing(application) || desiredByCollege.has(application.collegeId),
  );
  const removableIds = existing
    .filter((application) => !preserved.includes(application))
    .map(({ id }) => id);
  if (removableIds.length)
    await tx.collegeApplication.deleteMany({
      where: { organizationId, studentId, id: { in: removableIds } },
    });
  const reorder = preserved.filter((application) => {
    const next = desiredByCollege.get(application.collegeId);
    return next && next.preference !== application.preference;
  });
  for (const [index, application] of reorder.entries())
    await tx.collegeApplication.update({
      where: { id: application.id, organizationId },
      data: { preference: -index - 1 },
    });
  for (const application of reorder) {
    const next = desiredByCollege.get(application.collegeId)!;
    await tx.collegeApplication.update({
      where: { id: application.id, organizationId },
      data: { preference: next.preference },
    });
  }

  const missing = desired.filter(
    (item) => !preserved.some((application) => application.collegeId === item.collegeId),
  );
  if (missing.length)
    await tx.collegeApplication.createMany({
      data: missing.map(({ collegeId, preference }) => ({
        organizationId,
        studentId,
        collegeId,
        preference,
      })),
    });
  await assignApplicationSlugs(tx, organizationId, studentId);
  return true;
};

export const saveStudentProfile = (
  organizationId: string,
  userId: string,
  input: {
    firstName: string;
    middleName?: string | null;
    lastName: string;
    phone: string;
    gender: string;
    dob: string;
    fatherName: string;
    fatherMobile?: string | null;
    motherName?: string | null;
    motherMobile?: string | null;
    address: string;
    district: string;
    pinCode: string;
    stateId: string;
    hsPassYear?: number | null;
    hsMarks?: number | null;
    neetScore?: number | null;
    declarationAccepted: true;
    collegeIds: string[];
    countryIds: string[];
  },
) =>
  tenantTransaction(organizationId, async (tx) => {
    const student = await requireStudent(tx, organizationId, userId);
    const state = await tx.state.findFirst({
      where: { id: input.stateId, isActive: true },
      select: { id: true },
    });
    if (!state)
      throw new ApiError(400, "VALIDATION_ERROR", "Choose a valid state.");
    await tx.student.update({
      where: { id: student.id, organizationId },
      data: {
        firstName: input.firstName,
        middleName: input.middleName || null,
        lastName: input.lastName,
        phone: input.phone,
        fullName: [input.firstName, input.middleName, input.lastName]
          .filter(Boolean)
          .join(" "),
        gender: input.gender,
        dob: new Date(input.dob),
        fatherName: input.fatherName,
        fatherMobile: input.fatherMobile || null,
        motherName: input.motherName || null,
        motherMobile: input.motherMobile || null,
        address: input.address,
        district: input.district,
        pinCode: input.pinCode,
        stateId: input.stateId,
        hsPassYear: input.hsPassYear ?? null,
        hsMarks: input.hsMarks ?? null,
        neetScore: input.neetScore ?? null,
        declarationAcceptedAt: new Date(),
      },
    });
    await tx.user.update({
      where: { id: userId },
      data: {
        name: [input.firstName, input.middleName, input.lastName]
          .filter(Boolean)
          .join(" "),
      },
    });
    const ids = input.collegeIds;
    if (ids.length < 1 || ids.length > 2 || new Set(ids).size !== ids.length)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Choose one or two different colleges.",
      );
    const colleges = await tx.college.findMany({
      where: { organizationId, isActive: true, id: { in: ids } },
      select: { id: true },
    });
    if (colleges.length !== ids.length)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Choose active colleges from your organization.",
      );
    if (input.countryIds.length !== ids.length)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Choose a country for each college preference.",
      );
    const selectedColleges = await tx.college.findMany({
      where: { organizationId, id: { in: ids } },
      select: { id: true, country: true, countryId: true },
    });
    const selectedCountries = await tx.country.findMany({
      where: { id: { in: input.countryIds }, isActive: true },
      select: { id: true, name: true },
    });
    if (
      selectedCountries.length !== input.countryIds.length ||
      selectedColleges.some((c) => {
        const countryId = input.countryIds[ids.indexOf(c.id)];
        const country = selectedCountries.find((x) => x.id === countryId);
        return (
          !country ||
          !(
            c.countryId === countryId ||
            c.country.toLowerCase() === country.name.toLowerCase()
          )
        );
      })
    )
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "The selected college must match its country.",
      );
    await saveCollegeChoice(tx, organizationId, student, ids);
    return {
      fullName: [input.firstName, input.middleName, input.lastName]
        .filter(Boolean)
        .join(" "),
    };
  });

export const addStudentDocument = (
  organizationId: string,
  userId: string,
  upload: ParsedUpload,
) => {
  let uploadedAsset: CloudinaryDocumentMetadata | null = null;
  return tenantTransaction(organizationId, async (tx) => {
    const student = await requireStudent(tx, organizationId, userId);
    const kind = ["UPLOAD", "SCAN", "TRANSLATION"].includes(upload.fields.kind)
      ? (upload.fields.kind as "UPLOAD" | "SCAN" | "TRANSLATION")
      : "UPLOAD";
    const docTypeId = upload.fields.docTypeId?.trim() || null;
    const organization = await tx.organization.findFirst({
      where: { id: organizationId },
      select: { workspaceType: true },
    });
    if (organization?.workspaceType === "INTERNAL") {
      if (
        !new Set([
          "application/pdf",
          "application/msword",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "image/jpeg",
          "image/png",
          "image/webp",
        ]).has(upload.mimeType.toLowerCase())
      )
        throw new ApiError(
          415,
          "INVALID_FILE_TYPE",
          "Upload a PDF, DOC, DOCX, or image file.",
        );
      if (!docTypeId)
        throw new ApiError(400, "VALIDATION_ERROR", "Choose a document type.");
      const docType = await tx.lookupValue.findFirst({
        where: {
          id: docTypeId,
          organizationId,
          category: "student_document_type",
          isActive: true,
        },
        select: { id: true, code: true },
      });
      if (!docType)
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          "The document type is invalid.",
        );
    }
    const latest = await tx.studentDocument.findFirst({
      where: { organizationId, studentId: student.id, kind, docTypeId },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    const pendingStatus = await tx.lookupValue.findFirst({
      where: {
        organizationId,
        category: "student_document_status",
        code: "UPLOADED",
      },
      select: { id: true },
    });
    const documentId = randomUUID();
    const extension = getCloudinaryDocumentExtension(
      upload.file,
      upload.fileName.slice(upload.fileName.lastIndexOf(".")).toLowerCase(),
    );
    const asset = await uploadStudentDocumentToCloudinary({
      organizationId,
      studentId: student.id,
      documentId,
      fileName: upload.fileName,
      file: upload.file,
      extension,
    });
    uploadedAsset = asset;
    const document = await tx.studentDocument.create({
      data: {
        id: documentId,
        organizationId,
        studentId: student.id,
        docTypeId,
        kind,
        version: (latest?.version ?? 0) + 1,
        fileKey: null,
        ...asset,
        fileName: upload.fileName,
        mimeType: upload.mimeType,
        statusId: pendingStatus?.id ?? null,
        uploadedById: userId,
      },
      select: {
        id: true,
        fileName: true,
        kind: true,
        mimeType: true,
        sizeBytes: true,
        version: true,
        createdAt: true,
        status: { select: { label: true, code: true } },
        docType: { select: { id: true, code: true, label: true, isRequired: true } },
        rejectReason: true,
      },
    });
    if (document.docType?.code === "PASSPORT_SIZE_PHOTO")
      await tx.student.update({
        where: { id: student.id, organizationId },
        data: { photoFileKey: null },
      });
    const recipients = await officerIdsForStudent(tx, organizationId, student.id);
    if (recipients.length) await tx.notification.createMany({ data: recipients.map((recipientId) => ({ organizationId, userId: recipientId, type: "admission.student_document_uploaded", payload: { studentId: student.id, documentId: document.id, message: "A student document was uploaded or re-uploaded." } })) });
    return mapDocument(document, organization?.workspaceType === "INTERNAL");
  }).catch(async (error: unknown) => {
    if (uploadedAsset)
      await destroyCloudinaryStudentDocument(
        uploadedAsset.cloudinaryPublicId,
        uploadedAsset.cloudinaryResourceType,
      );
    throw error;
  });
};

const requireProofReference = (fields: ParsedUpload["fields"]) => {
  const utr = fields.utr?.trim();
  if (!utr || utr.length > 100)
    throw new ApiError(400, "VALIDATION_ERROR", "Enter the UTR or transaction reference from your payment.");
  const paidOn = new Date(fields.paidOn ?? "");
  // One day of tolerance: the date is sent without a time zone.
  if (Number.isNaN(paidOn.getTime()) || paidOn.getTime() > Date.now() + 24 * 60 * 60 * 1000)
    throw new ApiError(400, "VALIDATION_ERROR", "Enter the date you paid. It cannot be in the future.");
  return { utr, paidOn };
};

const assertProofAllowed = async (tx: Tx, organizationId: string, studentId: string, stage: "REGISTRATION" | "REMAINING", utr: string) => {
  if (stage === "REGISTRATION" && (await hasOpenPaymentLink(tx, organizationId, studentId)))
    throw new ApiError(409, "PAYMENT_LINK_ACTIVE", "You have an online payment link. Pay with it, or ask your counsellor to cancel it before uploading a proof.");
  if (stage === "REGISTRATION" && (await tx.payment.findFirst({ where: { organizationId, studentId, stage, status: "VERIFIED" }, select: { id: true } })))
    throw new ApiError(409, "REGISTRATION_ALREADY_PAID", "Your registration fee is already paid.");
  const used = await tx.payment.findFirst({
    where: {
      organizationId,
      utr: { equals: utr, mode: "insensitive" },
      // Students may resubmit their own proof for the same payment.
      OR: [{ status: "VERIFIED" }, { status: "PENDING", NOT: { studentId, stage } }],
    },
    select: { id: true },
  });
  if (used)
    throw new ApiError(409, "UTR_ALREADY_USED", "This UTR has already been submitted. Check the number and try again.");
};

export const addPaymentProof = async (
  organizationId: string,
  userId: string,
  upload: ParsedUpload,
) => {
  // Refuse a bad request before uploading. The upload itself runs outside a transaction because it can be slow.
  const proof = await tenantTransaction(organizationId, async (tx) => {
    const student = await requireStudent(tx, organizationId, userId);
    const stage =
      upload.fields.stage === "REMAINING" ? "REMAINING" : "REGISTRATION";
    const amount = Number(upload.fields.amount);
    if (!Number.isFinite(amount) || amount < MIN_PAYMENT_AMOUNT)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Enter the amount paid on the payment proof. It must be at least ₹0.01.",
      );
    if (!upload.file.length)
      throw new ApiError(400, "FILE_REQUIRED", "Choose a file to upload.");
    const { utr, paidOn } = requireProofReference(upload.fields);

    await assertProofAllowed(tx, organizationId, student.id, stage, utr);
    return { student, stage, amount, utr, paidOn } as const;
  });
  const { fileKey } = await storeStudentFile({
    organizationId,
    studentId: proof.student.id,
    file: upload.file,
    maxBytes: MAX_PAYMENT_PROOF_BYTES,
  });
  return savePaymentProof(organizationId, userId, upload, { ...proof, fileKey }).catch(async (error: unknown) => {
    await removeStoredFile(fileKey);
    throw error;
  });
};

const savePaymentProof = (
  organizationId: string,
  userId: string,
  upload: ParsedUpload,
  { student, stage, amount, utr, paidOn, fileKey }: {
    student: { id: string };
    stage: "REGISTRATION" | "REMAINING";
    amount: number;
    utr: string;
    paidOn: Date;
    fileKey: string;
  },
) =>
  tenantTransaction(organizationId, async (tx) => {
    // Two uploads at once must not both create the first payment for this stage.
    await lockStudentPayments(tx, organizationId, student.id);
    await assertProofAllowed(tx, organizationId, student.id, stage, utr);
    const existing = await tx.payment.findFirst({
      where: { organizationId, studentId: student.id, stage },
      orderBy: { attemptNo: "desc" },
      select: { id: true, attemptNo: true, status: true },
    });
    const data = paymentProofResubmissionData({
      amount,
      paidOn,
      utr,
      proofFileKey: fileKey,
    });
    const payment =
      existing && existing.status !== "VERIFIED"
        ? await tx.payment.update({
            where: { id: existing.id },
            data,
            select: {
              id: true,
              stage: true,
              amount: true,
              amountPaid: true,
              paidOn: true,
              utr: true,
              attemptNo: true,
              status: true,
              remarks: true,
              verifiedAt: true,
              createdAt: true,
              proofFileKey: true,
            },
          })
        : await tx.payment.create({
            data: {
              organizationId,
              studentId: student.id,
              stage,
              attemptNo: (existing?.attemptNo ?? 0) + 1,
              ...data,
            },
            select: {
              id: true,
              stage: true,
              amount: true,
              amountPaid: true,
              paidOn: true,
              utr: true,
              attemptNo: true,
              status: true,
              remarks: true,
              verifiedAt: true,
              createdAt: true,
              proofFileKey: true,
            },
          });
    await tx.paymentProof.create({ data: { organizationId, paymentId: payment.id, storageKey: fileKey, fileName: upload.fileName, mimeType: upload.mimeType, sizeBytes: upload.file.length, uploadedById: userId } });
    await notifyRole(tx, organizationId, "ACCOUNTS", "payment.registration_proof_uploaded", {
      paymentId: payment.id,
      studentId: student.id,
      message: "A student uploaded a payment proof. Open Payments to review it.",
    });
    return mapPayment(payment);
  });

export const getStudentFile = (
  organizationId: string,
  userId: string,
  type: "document" | "payment",
  id: string,
) =>
  tenantTransaction(organizationId, async (tx) => {
    const student = await requireStudent(tx, organizationId, userId);
    if (type === "document") {
      const document = await tx.studentDocument.findFirst({
        where: { id, organizationId, studentId: student.id },
        select: {
          fileName: true,
          storageProvider: true,
          fileKey: true,
          cloudinaryPublicId: true,
          cloudinaryResourceType: true,
          cloudinaryFormat: true,
        },
      });
      if (!document) throw new ApiError(404, "NOT_FOUND", "File not found.");
      return document;
    }
    const file = await tx.payment.findFirst({
      where: { id, organizationId, studentId: student.id },
      select: { proofFileKey: true },
    });
    if (!file) throw new ApiError(404, "NOT_FOUND", "File not found.");
    if (!file.proofFileKey) throw new ApiError(404, "NOT_FOUND", "File not found.");
    return file;
  });
