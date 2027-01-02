import type { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import type { HardCopyUser } from "../hard-copies/access.js";
import { findStudent } from "../hard-copies/student-detail.js";

/** The papers of a student that are in the office now. All of them lie in one rack. */
export const readPapers = (tx: Prisma.TransactionClient, organizationId: string, studentId: string) =>
  tx.hardCopyReceipt.findMany({
    where: { organizationId, studentId, removedAt: null },
    orderBy: { document: "asc" },
    select: { id: true, document: true, receivedOn: true, receivedBy: { select: { name: true } }, rackCollege: { select: { name: true } } },
  });

/** The Give popup. The names of the parents only fill the form; the person who signs may correct them. */
export const getHandoverStudent = (user: HardCopyUser, studentId: string) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId } = user;
    const { registrationId, fullName, fatherName, college, cancelled } = await findStudent(tx, user, studentId);
    const papers = await readPapers(tx, organizationId, studentId);
    const family = await tx.student.findFirst({ where: { id: studentId, organizationId }, select: { motherName: true } });
    return {
      student: { studentId, registrationId, fullName, fatherName, motherName: family?.motherName ?? null, college, cancelled },
      rack: papers[0]?.rackCollege?.name ?? null,
      papers: papers.map(({ id, document, receivedOn, receivedBy }) => ({ receiptId: id, document, receivedOn: receivedOn.toISOString().slice(0, 10), by: receivedBy.name })),
    };
  });
