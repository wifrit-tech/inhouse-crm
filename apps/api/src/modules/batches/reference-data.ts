import { EMPLOYEE_ROLES } from "../employees/service.js";
import { tenantTransaction } from "../../lib/prisma.js";

/**
 * Names for the filters and the batch form. Batch staff cannot open the college, branch or employee APIs, so only the
 * names needed here are returned. The full employee list, used to choose Who Manage, goes to an Organization Admin only.
 */
export const batchReferenceData = (organizationId: string, isAdmin: boolean) =>
  tenantTransaction(organizationId, async (tx) => {
    const employee = { id: true, name: true } as const;
    const byName = [{ name: "asc" as const }, { id: "asc" as const }];
    const batches = await tx.batch.findMany({
      where: { organizationId },
      orderBy: [{ departureDate: "desc" }, { name: "asc" }],
      select: {
        id: true,
        batchNo: true,
        name: true,
        collegeId: true,
        departureDate: true,
        capacity: true,
        _count: {
          select: {
            students: {
              where: { cancelledAt: null, student: { cancelledAt: null } },
            },
          },
        },
      },
    });
    return {
      batches: batches.map(({ _count, ...batch }) => ({
        ...batch,
        studentCount: _count.students,
      })),
      // Inactive colleges stay in the list for filtering, because older batches may use them.
      colleges: await tx.college.findMany({
        where: { organizationId },
        orderBy: byName,
        select: { id: true, name: true, country: true, isActive: true },
      }),
      branches: (
        await tx.branch.findMany({
          where: { organizationId },
          orderBy: { branchName: "asc" },
          select: { id: true, branchName: true },
        })
      ).map(({ id, branchName }) => ({ id, name: branchName })),
      counsellors: await tx.user.findMany({
        where: {
          organizationId,
          assignedLeads: { some: { studentProfiles: { some: {} } } },
        },
        orderBy: byName,
        select: employee,
      }),
      managers: await tx.user.findMany({
        where: { organizationId, managedBatches: { some: {} } },
        orderBy: byName,
        select: employee,
      }),
      employees: isAdmin
        ? await tx.user.findMany({
            where: {
              organizationId,
              status: "ACTIVE",
              role: { in: [...EMPLOYEE_ROLES] },
              studentProfile: { is: null },
            },
            orderBy: byName,
            select: { ...employee, role: true },
          })
        : [],
    };
  });
