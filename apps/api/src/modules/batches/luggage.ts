import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { studentRecipients } from "../admissions/service.js";
import { FLY_LIMIT_DAYS, visaCountdown } from "../admissions/visa-validity.js";
import { optionSelect, ruleCode } from "../dropdowns/options.js";
import { batchLabel, lockStudents } from "./service.js";

const refused = (code: string, message: string) =>
  new ApiError(409, code, message);

/** Marks luggage as added once, for a student of this batch who can still fly on the visa of the batch's college. */
export const addLuggage = (
  actor: { organizationId: string; userId: string },
  batchId: string,
  studentId: string,
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    // The same lock as adding and removing students, so two clicks cannot both succeed.
    await lockStudents(tx, organizationId, [studentId]);
    const link = await tx.batchStudent.findFirst({
      where: {
        organizationId,
        batchId,
        studentId,
        cancelledAt: null,
        student: { cancelledAt: null },
      },
      select: {
        id: true,
        luggageAddedAt: true,
        batch: {
          select: {
            batchNo: true,
            name: true,
            collegeId: true,
            flyStatus: true,
            departureDate: true,
          },
        },
        student: {
          select: {
            fullName: true,
            departureAt: true,
            ticketStatus: { select: optionSelect },
          },
        },
      },
    });
    if (!link)
      throw refused(
        "NOT_IN_BATCH",
        "This student is no longer in this batch. Refresh the list and try again.",
      );
    const { batch, student } = link;
    if (link.luggageAddedAt)
      throw refused(
        "LUGGAGE_ALREADY_ADDED",
        `Luggage was already added for ${student.fullName}.`,
      );
    const application = batch.collegeId
      ? await tx.collegeApplication.findFirst({
          where: {
            organizationId,
            studentId,
            collegeId: batch.collegeId,
            withdrawnAt: null,
          },
          select: {
            visaReceivedOn: true,
            visaStatus: { select: optionSelect },
          },
        })
      : null;
    const visa = visaCountdown({
      visaReceived: ruleCode(application?.visaStatus) === "RECEIVED",
      visaReceivedOn: application?.visaReceivedOn ?? null,
      ticketBooked: ruleCode(student.ticketStatus) === "BOOKED",
      departureAt: student.departureAt,
      batchFlew: batch.flyStatus === "FLY",
      batchDate: batch.departureDate,
    });
    if (!visa)
      throw refused(
        "LUGGAGE_NOT_ALLOWED",
        `Luggage can be added after the visa of ${student.fullName} is received and its entry date is set.`,
      );
    if (visa.flownOn)
      throw refused(
        "LUGGAGE_NOT_ALLOWED",
        `${student.fullName} has already flown, so luggage cannot be added.`,
      );
    if (!visa.canFly)
      throw refused(
        "VISA_FLY_LIMIT",
        `${FLY_LIMIT_DAYS} days have passed since the visa entry date of ${student.fullName}. They must reapply for the visa.`,
      );

    const luggageAddedAt = new Date();
    await tx.batchStudent.update({
      where: { id: link.id, organizationId },
      data: { luggageAddedAt, luggageAddedById: actor.userId },
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: actor.userId,
        action: "student.luggage_added",
        recordType: "Student",
        recordId: studentId,
        // `to` lets the batch history find it, like the other changes of a student.
        metadata: { from: null, to: batchId },
      },
    });
    const { studentUserId, staffIds } = await studentRecipients(
      tx,
      organizationId,
      studentId,
    );
    await tx.notification.createMany({
      data: [...(studentUserId ? [studentUserId] : []), ...staffIds].map(
        (userId) => ({
          organizationId,
          userId,
          type: "student.luggage_added",
          payload: {
            studentId,
            batchId,
            message: `${student.fullName}: luggage added for batch ${batchLabel(batch)}.`,
          },
        }),
      ),
    });
    return { studentId, batchId, luggageAddedAt };
  });
