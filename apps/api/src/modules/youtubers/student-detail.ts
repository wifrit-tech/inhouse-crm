import type { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { withActivityEmployeeNames } from "../leads/service.js";

const MAX_ACTIVITIES = 100;
const text = (value: unknown) => (typeof value === "string" && value ? value : null);

/**
 * Picks what a YouTuber may read from an activity. Anything not listed here stays out, including the notes and
 * reasons that staff write for each other.
 */
export const publicActivity = (activity: { id: string; type: string; createdAt: Date; metadata: unknown; actor: { name: string } | null }) => {
  const { metadata } = activity;
  const data = (metadata && typeof metadata === "object" && !Array.isArray(metadata) ? metadata : {}) as Record<string, unknown>;
  const assigned = "fromEmployeeName" in data || "toEmployeeName" in data;
  return {
    id: activity.id,
    title: data.action === "FOLLOW_UP_COMPLETED" ? "FOLLOW_UP_COMPLETED" : activity.type,
    actorName: activity.actor?.name ?? null,
    createdAt: activity.createdAt,
    // The UPDATED activity keeps objects here, which are not shown.
    status: text(data.before) && text(data.after) ? { from: text(data.before)!, to: text(data.after)! } : null,
    assignee: assigned ? { from: text(data.fromEmployeeName), to: text(data.toEmployeeName) } : null,
    scheduledAt: text(data.scheduledAt),
    callOutcome: text(data.callOutcome),
  };
};

/** One student credited to the signed-in YouTuber. Anyone else's student is reported as not found. */
export const youTuberStudentDetail = ({ organizationId, userId }: { organizationId: string; userId: string }, leadId: string) =>
  tenantTransaction(organizationId, async (tx) => {
    const where = {
      id: leadId,
      organizationId,
      deletedAt: null,
      youTuber: { is: { organizationId, userId, isActive: true, user: { is: { role: "YOUTUBER", status: "ACTIVE" } } } },
    } satisfies Prisma.LeadWhereInput;
    const lead = await tx.lead.findFirst({
      where,
      select: {
        id: true, name: true, phone: true, alternatePhone: true, email: true, address: true, city: true, pincode: true,
        parentName: true, dateOfBirth: true, gender: true, neetScore: true, hsScore: true, hsPassYear: true,
        source: true, campaign: true, course: true, purpose: true, priority: true, enquiryDate: true, nextFollowUpAt: true,
        createdAt: true, lifecycleStatus: true,
        state: { select: { name: true } },
        area: { select: { name: true } },
        branch: { select: { branchName: true } },
        assignedTo: { select: { name: true } },
        youTuber: { select: { name: true } },
        studentProfiles: { where: { cancelledAt: null }, select: { id: true }, take: 1 },
        assignments: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true, createdAt: true,
            fromEmployee: { select: { name: true } },
            toEmployee: { select: { name: true } },
            assigner: { select: { name: true } },
          },
        },
      },
    });
    if (!lead) throw new ApiError(404, "NOT_FOUND", "This student was not found. Refresh the list and try again.");
    const activities = await tx.leadActivity.findMany({
      where: { organizationId, leadId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: MAX_ACTIVITIES,
      select: { id: true, type: true, metadata: true, createdAt: true, actor: { select: { name: true } } },
    });
    const { lifecycleStatus, state, area, branch, assignedTo, youTuber, studentProfiles, assignments, ...details } = lead;
    return {
      ...details,
      status: studentProfiles.length ? "REGISTERED" : lifecycleStatus,
      state: state?.name ?? null,
      areaName: area?.name ?? null,
      branchName: branch?.branchName ?? null,
      assignedToName: assignedTo?.name ?? null,
      youTuberName: youTuber?.name ?? null,
      assignments: assignments.map(({ id, createdAt, fromEmployee, toEmployee, assigner }) => ({
        id, createdAt, from: fromEmployee?.name ?? null, to: toEmployee?.name ?? null, by: assigner?.name ?? null,
      })),
      activities: (await withActivityEmployeeNames(tx, organizationId, activities)).map(publicActivity),
    };
  });
