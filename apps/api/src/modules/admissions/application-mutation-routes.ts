import { type Router } from "express";
import { withTenant } from "../../middleware/with-tenant.js";
import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { parseSingleFile, detectStudentDocumentType } from "../student/upload.js";
import { removeStoredFile, sendStoredFile, storeStudentFile } from "../student/stored-file.js";
import { buildAdmissionApplicationUpdateWhere, getAdmissionApplication, officerApplicationAccess, officerIdsForStudent, updateApplicationExam, updateApplicationStatus, updateApplicationTravelStatus, updateStudentTicket, saveApplicationCustomFields } from "./service.js";
import { optionSelect, ruleCode } from "../dropdowns/options.js";
import { account, admissionEmployee, asyncRoute, organizationAdmin, customFieldsSchema, examSchema, invitationUpdateSchema, statusSchema, ticketSchema, visaUpdateSchema } from "./route-support.js";

export const registerAdmissionApplicationMutationRoutes = (router: Router) => {router.patch(
  "/applications/:applicationId/status",
  withTenant(["applications:manage", "students:write"]),
  asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req, true);
    const parsed = statusSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Choose a valid application status.",
      );
    if (parsed.data.status === "REJECTED" && !parsed.data.remarks?.trim())
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Provide a reason when rejecting an application.",
      );
    const result = await updateApplicationStatus({
      organizationId: a.organizationId,
      userId: a.userId,
      isAdmin: a.isAdmin,
      canAssign: a.canAssign,
      canUpdateAssignedCollege: a.canUpdateAssignedCollege,
      applicationId: String(req.params.applicationId),
      statusCode: parsed.data.status,
      remarks: parsed.data.remarks,
      isAdmissionEmployee: a.role === "ADMISSION",
    });
    sendResponse(res, 200, "Application status updated.", result);
  }),
);

/** The Additional Details tab. Only people who can open the application fill it in, never every holder of students:write. */
router.patch(
  "/applications/:applicationId/custom-fields",
  withTenant(["applications:manage", "students:write"]),
  asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req, true);
    if (!a.isAdmin && a.role !== "ADMISSION") throw new ApiError(403, "FORBIDDEN", "You cannot access admission records.");
    const parsed = customFieldsSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "The extra fields could not be read. Refresh the page and try again.");
    const customFields = await saveApplicationCustomFields({
      organizationId: a.organizationId,
      userId: a.userId,
      isAdmin: a.isAdmin,
      applicationId: String(req.params.applicationId),
      ipAddress: req.ip,
      userAgent: req.get("user-agent")?.slice(0, 500),
    }, parsed.data.customFields);
    sendResponse(res, 200, "Additional details saved.", { customFields });
  }),
);

router.get(
  "/applications/:applicationId/assignees",
  withTenant("applications:manage"),
  asyncRoute(async (req, res) => {
    const a = await organizationAdmin(req);
    const application = await tenantPrisma.collegeApplication.findFirst({
      where: {
        id: String(req.params.applicationId),
        organizationId: a.organizationId,
        withdrawnAt: null,
      },
      select: { collegeId: true },
    });
    if (!application)
      throw new ApiError(404, "NOT_FOUND", "Application not found.");
    const rows = await tenantPrisma.employeeCollegeAccess.findMany({
      where: {
        organizationId: a.organizationId,
        collegeId: application.collegeId,
        employee: { status: "ACTIVE", role: "ADMISSION" },
      },
      orderBy: [{ employee: { name: "asc" } }, { employeeId: "asc" }],
      select: { employee: { select: { id: true, name: true, email: true } } },
    });
    sendResponse(
      res,
      200,
      "Employees with access to this college retrieved.",
      rows.map(({ employee }) => employee),
    );
  }),
);

router.patch(
  "/applications/:applicationId/exam",
  withTenant(["applications:manage", "students:write"]),
  asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req, true);
    const parsed = examSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Provide valid exam or interview details.",
      );
    const result = await updateApplicationExam({
      organizationId: a.organizationId,
      userId: a.userId,
      isAdmin: a.isAdmin,
      canAssign: a.canAssign,
      canUpdateAssignedCollege: a.canUpdateAssignedCollege,
      applicationId: String(req.params.applicationId),
      examTypeId: parsed.data.examTypeId,
      examAt: parsed.data.examAt ? new Date(String(parsed.data.examAt)) : null,
      examModeId: parsed.data.examModeId,
      examStatusCode: parsed.data.examStatus,
      examResult: parsed.data.result,
      remarks: parsed.data.remarks,
      isAdmissionEmployee: a.role === "ADMISSION",
    });
    sendResponse(res, 200, "Exam or interview details updated.", result);
  }),
);

for (const kind of ["invitation", "visa"] as const) {
  router.patch(
    `/applications/:applicationId/${kind}`,
    withTenant(["applications:manage", "students:write"]),
    asyncRoute(async (req, res) => {
      const a = await admissionEmployee(req, true);
      const invitation = kind === "invitation" ? invitationUpdateSchema.safeParse(req.body) : null;
      const visa = kind === "visa" ? visaUpdateSchema.safeParse(req.body) : null;
      const parsed = (invitation ?? visa)!;
      if (!parsed.success)
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          kind === "invitation"
            ? "Choose a valid status and entry date."
            : "Choose a valid status and visa entry date.",
        );
      const result = await updateApplicationTravelStatus({
        organizationId: a.organizationId,
        userId: a.userId,
        isAdmin: a.isAdmin,
        canAssign: a.canAssign,
        canUpdateAssignedCollege: a.canUpdateAssignedCollege,
        applicationId: String(req.params.applicationId),
        kind,
        statusCode: parsed.data.status,
        entryDate: invitation?.data?.entryDate,
        receivedOn: visa?.data?.receivedOn,
        isAdmissionEmployee: a.role === "ADMISSION",
      });
      sendResponse(res, 200, `${kind} status updated.`, result);
    }),
  );
  router.post(
    `/applications/:applicationId/${kind}/file`,
    withTenant(["applications:manage", "students:write"]),
    asyncRoute(async (req, res) => {
      const a = await admissionEmployee(req, true);
      // Admission staff work in any order; other roles keep the step sequence.
      const enforceSteps = a.role !== "ADMISSION";
      const application = await getAdmissionApplication({
        organizationId: a.organizationId,
        userId: a.userId,
        isAdmin: a.isAdmin,
        canAssign: a.canAssign,
        canUpdateAssignedCollege: a.canUpdateAssignedCollege,
        applicationId: String(req.params.applicationId),
      });
      if (!application)
        throw new ApiError(404, "NOT_FOUND", "Application not found.");
      if (
        enforceSteps &&
        kind === "invitation" &&
        (application.status?.code !== "ADMISSION_LETTER_RECEIVED" ||
          !["COMPLETED", "PASSED", "FAILED", "NOT_REQUIRED"].includes(
            application.examStatus?.code ?? "",
          ))
      )
        throw new ApiError(
          409,
          "ADMISSION_STEP_LOCKED",
          "Invitation file upload is available after the exam or interview is completed.",
        );
      if (enforceSteps && kind === "visa" && application.invitationStatus?.code !== "RECEIVED")
        throw new ApiError(
          409,
          "ADMISSION_STEP_LOCKED",
          "Visa file upload is available after the invitation is received.",
        );
      const upload = await parseSingleFile(req, { studentDocument: true });
      const { fileKey } = await storeStudentFile({
        organizationId: a.organizationId,
        studentId: application.studentId,
        file: upload.file,
      });
      try {
        const field =
          kind === "invitation" ? "invitationFileKey" : "visaFileKey";
        await tenantTransaction(a.organizationId, async (tx) => {
          const current = await tx.collegeApplication.findFirst({
            where: {
              ...buildAdmissionApplicationUpdateWhere({
                organizationId: a.organizationId,
                userId: a.userId,
                isAdmin: a.isAdmin,
                canAssign: a.canAssign,
                canUpdateAssignedCollege: a.canUpdateAssignedCollege,
              }),
              id: application.id,
            },
            select: {
              status: { select: optionSelect },
              examStatus: { select: optionSelect },
              invitationStatus: { select: optionSelect },
              student: {
                select: {
                  userId: true,
                  lead: { select: { assignedToId: true } },
                },
              },
              college: { select: { name: true } },
            },
          });
          if (!current)
            throw new ApiError(404, "NOT_FOUND", "Application not found.");
          if (
            enforceSteps &&
            kind === "invitation" &&
            (ruleCode(current.status) !== "ADMISSION_LETTER_RECEIVED" ||
              !["COMPLETED", "PASSED", "FAILED", "NOT_REQUIRED"].includes(
                ruleCode(current.examStatus) ?? "",
              ))
          )
            throw new ApiError(
              409,
              "ADMISSION_STEP_LOCKED",
              "Invitation file upload is available after the exam or interview is completed.",
            );
          if (enforceSteps && kind === "visa" && ruleCode(current.invitationStatus) !== "RECEIVED")
            throw new ApiError(
              409,
              "ADMISSION_STEP_LOCKED",
              "Visa file upload is available after the invitation is received.",
            );
          await tx.collegeApplication.update({
            where: { id: application.id, organizationId: a.organizationId },
            data: { [field]: fileKey },
          });
          await tx.auditLog.create({
            data: {
              organizationId: a.organizationId,
              actorUserId: a.userId,
              action: `admission.${kind}_file_uploaded`,
              recordType: "CollegeApplication",
              recordId: application.id,
            },
          });
          const recipients = [
            current.student.userId,
            current.student.lead?.assignedToId,
          ];
          if (recipients.some(Boolean))
            await tx.notification.createMany({
              data: [
                ...new Set(
                  recipients.filter((id): id is string => Boolean(id)),
                ),
              ].map((userId) => ({
                organizationId: a.organizationId,
                userId,
                type: `admission.${kind}_file_uploaded`,
                payload: {
                  applicationId: application.id,
                  collegeName: current.college.name,
                  message: `A ${kind} file was uploaded for your application.`,
                },
              })),
            });
        });
      } catch (error) {
        await removeStoredFile(fileKey);
        throw error;
      }
      sendResponse(res, 201, `${kind} file uploaded.`, {
        fileName: upload.fileName,
      });
    }),
  );
  router.get(
    `/applications/:applicationId/${kind}/file`,
    withTenant("applications:read"),
    asyncRoute(async (req, res) => {
      const a = await admissionEmployee(req);
      const application = await getAdmissionApplication({
        organizationId: a.organizationId,
        userId: a.userId,
        isAdmin: a.isAdmin,
        canAssign: a.canAssign,
        applicationId: String(req.params.applicationId),
      });
      const key =
        application?.[`${kind}FileKey` as "invitationFileKey" | "visaFileKey"];
      if (!key) throw new ApiError(404, "NOT_FOUND", `${kind} file not found.`);
      await sendStoredFile(res, key);
    }),
  );
}

router.patch(
  "/students/:studentId/flight-ticket",
  withTenant(["applications:manage", "students:write"]),
  asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req, true);
    const isManager = a.isAdmin;
    const parsed = ticketSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Provide valid flight ticket details.",
      );
    const result = await updateStudentTicket({
      organizationId: a.organizationId,
      userId: a.userId,
      studentId: String(req.params.studentId),
      isManager,
      canUpdateAssignedCollege: a.canUpdateAssignedCollege,
      data: {
        ...parsed.data,
        departureAt: new Date(parsed.data.departureAt),
        statusCode: parsed.data.status,
      },
    });
    sendResponse(res, 200, "Flight ticket updated.", result);
  }),
);

router.post(
  "/students/:studentId/flight-ticket/file",
  withTenant(["applications:manage", "students:write"]),
  asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req, true);
    const isManager = a.isAdmin;
    const student = await tenantPrisma.student.findFirst({
      where: {
        id: String(req.params.studentId),
        organizationId: a.organizationId,
        cancelledAt: null,
        registrationCompletedAt: { not: null },
        ...(isManager || a.canUpdateAssignedCollege
          ? {}
          : {
              applications: {
                some: {
                  organizationId: a.organizationId,
                  withdrawnAt: null,
                  ...officerApplicationAccess(a.organizationId, a.userId),
                },
              },
            }),
      },
      select: { id: true },
    });
    if (!student) throw new ApiError(404, "NOT_FOUND", "Student not found.");
    const upload = await parseSingleFile(req, { studentDocument: true });
    const { fileKey } = await storeStudentFile({
      organizationId: a.organizationId,
      studentId: student.id,
      file: upload.file,
    });
    try {
      await tenantTransaction(a.organizationId, async (tx) => {
        const current = await tx.student.findFirst({
          where: {
            id: student.id,
            organizationId: a.organizationId,
            cancelledAt: null,
            registrationCompletedAt: { not: null },
            ...(isManager || a.canUpdateAssignedCollege
              ? {}
              : {
                  applications: {
                    some: {
                      withdrawnAt: null,
                      ...officerApplicationAccess(a.organizationId, a.userId),
                    },
                  },
                }),
          },
          select: {
            id: true,
            userId: true,
            lead: { select: { assignedToId: true } },
          },
        });
        if (!current)
          throw new ApiError(404, "NOT_FOUND", "Student not found.");
        await tx.student.update({
          where: { id: student.id, organizationId: a.organizationId },
          data: { ticketFileKey: fileKey },
        });
        await tx.auditLog.create({
          data: {
            organizationId: a.organizationId,
            actorUserId: a.userId,
            action: "admission.flight_ticket_file_uploaded",
            recordType: "Student",
            recordId: student.id,
          },
        });
        const staffIds = await officerIdsForStudent(tx, a.organizationId, student.id);
        const recipients = [
          ...new Set(
            [current.userId, current.lead?.assignedToId, ...staffIds].filter(
              (id): id is string => Boolean(id),
            ),
          ),
        ];
        if (recipients.length)
          await tx.notification.createMany({
            data: recipients.map((userId) => ({
              organizationId: a.organizationId,
              userId,
              type: "admission.flight_ticket_uploaded",
              payload: {
                studentId: student.id,
                message: "A flight ticket was uploaded.",
              },
            })),
          });
      });
    } catch (error) {
      await removeStoredFile(fileKey);
      throw error;
    }
    sendResponse(res, 201, "Flight ticket file uploaded.", {
      fileName: upload.fileName,
    });
  }),
);

router.get(
  "/students/:studentId/flight-ticket/file",
  withTenant("applications:read"),
  asyncRoute(async (req, res) => {
    const a = await account(req, ["ADMISSION", "CRM_ORGANIZATION_ADMIN"]);
    const isManager = a.isAdmin;
    const student = await tenantPrisma.student.findFirst({
      where: {
        id: String(req.params.studentId),
        organizationId: a.organizationId,
        cancelledAt: null,
        registrationCompletedAt: { not: null },
        ...(isManager
          ? {}
          : {
              applications: {
                some: {
                  organizationId: a.organizationId,
                  withdrawnAt: null,
                  ...officerApplicationAccess(a.organizationId, a.userId),
                },
              },
            }),
      },
      select: { ticketFileKey: true },
    });
    if (!student?.ticketFileKey)
      throw new ApiError(404, "NOT_FOUND", "Flight ticket file not found.");
    await sendStoredFile(res, student.ticketFileKey);
  }),
);

router.post(
  "/applications/:applicationId/letter",
  withTenant(["applications:manage", "students:write"]),
  asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req, true);
    const application = await getAdmissionApplication({
      organizationId: a.organizationId,
      userId: a.userId,
      isAdmin: a.isAdmin,
      canAssign: a.canAssign,
      canUpdateAssignedCollege: a.canUpdateAssignedCollege,
      applicationId: String(req.params.applicationId),
    });
    if (!application)
      throw new ApiError(
        a.isAdmin ? 404 : 403,
        a.isAdmin ? "NOT_FOUND" : "FORBIDDEN",
        a.isAdmin
          ? "Application not found."
          : "You do not have access to this college application.",
      );
    const upload = await parseSingleFile(req, { studentDocument: true });
    const detected = detectStudentDocumentType(upload.file);
    if (detected?.extension !== ".pdf")
      throw new ApiError(
        415,
        "INVALID_FILE_TYPE",
        "Upload the admission letter as a PDF.",
      );
    const type = await tenantPrisma.lookupValue.findFirst({
      where: {
        organizationId: a.organizationId,
        category: "student_document_type",
        code: "ADMISSION_LETTER",
        isActive: true,
      },
      select: { id: true },
    });
    if (!type)
      throw new ApiError(
        500,
        "CONFIGURATION_ERROR",
        "Admission letter document type is not configured.",
      );
    const { fileKey, asset } = await storeStudentFile({
      organizationId: a.organizationId,
      studentId: application.studentId,
      file: upload.file,
    });
    try {
      const result = await tenantTransaction(a.organizationId, async (tx) => {
        const current = await tx.collegeApplication.findFirst({
          where: {
            ...buildAdmissionApplicationUpdateWhere({
              organizationId: a.organizationId,
              userId: a.userId,
              isAdmin: a.isAdmin,
              canAssign: a.canAssign,
              canUpdateAssignedCollege: a.canUpdateAssignedCollege,
            }),
            id: application.id,
          },
          select: {
            id: true,
            studentId: true,
            collegeId: true,
            preference: true,
            assignedToId: true,
            status: { select: optionSelect },
            student: {
              select: {
                userId: true,
                lead: { select: { assignedToId: true } },
              },
            },
            college: { select: { name: true } },
          },
        });
        if (!current)
          throw new ApiError(404, "NOT_FOUND", "Application not found.");
        if (a.role !== "ADMISSION" && ruleCode(current.status) !== "APPLIED")
          throw new ApiError(
            409,
            "ADMISSION_STEP_LOCKED",
            "Upload the admission letter after the application is marked Applied.",
          );
        const previous = await tx.studentDocument.findFirst({
          where: {
            organizationId: a.organizationId,
            studentId: current.studentId,
            docTypeId: type.id,
            kind: "UPLOAD",
          },
          orderBy: { version: "desc" },
          select: { version: true },
        });
        const document = await tx.studentDocument.create({
          data: {
            organizationId: a.organizationId,
            studentId: current.studentId,
            docTypeId: type.id,
            kind: "UPLOAD",
            version: (previous?.version ?? 0) + 1,
            // The application finds its letter by this value, so it is kept with the Cloudinary details.
            fileKey,
            ...asset,
            fileName: upload.fileName,
            mimeType: detected.mimeType,
            uploadedById: a.userId,
          },
          select: { id: true, fileName: true },
        });
        const status = await tx.lookupValue.findFirst({
          where: {
            organizationId: a.organizationId,
            category: "college_application.status",
            code: "ADMISSION_LETTER_RECEIVED",
            isActive: true,
          },
          select: { id: true, label: true },
        });
        if (!status)
          throw new ApiError(
            500,
            "CONFIGURATION_ERROR",
            "Application statuses are not configured.",
          );
        await tx.collegeApplication.update({
          where: { id: current.id, organizationId: a.organizationId },
          data: {
            letterFileKey: fileKey,
            letterReceivedAt: new Date(),
            statusId: status.id,
          },
        });
        await tx.collegeApplicationHistory.create({
          data: {
            organizationId: a.organizationId,
            applicationId: current.id,
            changedById: a.userId,
            eventType: "ADMISSION_LETTER_RECEIVED",
            previousValue: current.status?.code ?? null,
            newValue: "ADMISSION_LETTER_RECEIVED",
            studentMessage: `Application to ${current.college.name}: status changed to Admission Letter Received.`,
          },
        });
        await tx.auditLog.create({
          data: {
            organizationId: a.organizationId,
            actorUserId: a.userId,
            action: "admission.letter_received",
            recordType: "CollegeApplication",
            recordId: current.id,
          },
        });
        const recipients = [
          current.student.userId,
          current.student.lead?.assignedToId,
        ].filter((id): id is string => Boolean(id));
        if (recipients.length)
          await tx.notification.createMany({
            data: [...new Set(recipients)].map((userId) => ({
              organizationId: a.organizationId,
              userId,
              type: "admission.letter_received",
              payload: {
                applicationId: current.id,
                collegeName: current.college.name,
                message: `An admission letter from ${current.college.name} has been received.`,
              },
            })),
          });
        return { ...document, letterReceivedAt: new Date() };
      });
      sendResponse(res, 201, "Admission letter uploaded.", result);
    } catch (error) {
      await removeStoredFile(fileKey);
      throw error;
    }
  }),
);

};
