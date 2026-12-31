import type { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { sendInvitation, type RequestMeta } from "../auth/service.js";
import type { YouTuberCreateInput, YouTuberListQuery } from "./schema.js";

interface Actor {
  organizationId: string;
  userId: string;
}

const RECENT_STUDENTS = 5;
const notFound = () => new ApiError(404, "NOT_FOUND", "This YouTuber was not found. Refresh the list and try again.");
const isUniqueViolation = (error: unknown) =>
  typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002";

export const listYouTuberStates = (organizationId: string) =>
  tenantTransaction(organizationId, (tx) =>
    tx.state.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  );

export const listYouTubers = (organizationId: string, { page, limit, search }: YouTuberListQuery) =>
  tenantTransaction(organizationId, async (tx) => {
    const contains = { contains: search, mode: "insensitive" as const };
    const where: Prisma.YouTuberWhereInput = {
      organizationId,
      ...(search ? { OR: [{ name: contains }, { email: contains }, { phone: contains }] } : {}),
    };
    const rows = await tx.youTuber.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        createdAt: true,
        state: { select: { name: true } },
        user: { select: { status: true } },
        _count: { select: { leads: { where: { deletedAt: null } } } },
      },
    });
    const total = await tx.youTuber.count({ where });
    return {
      items: rows.map(({ state, user, _count, ...row }) => ({
        ...row,
        state: state?.name ?? null,
        // Older YouTubers exist only as a name on leads.
        status: user?.status ?? "NO_LOGIN",
        leadCount: _count.leads,
      })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  });

/** Creates the login and emails the same "create your password" link that employees get. */
export const createYouTuber = async (actor: Actor, input: YouTuberCreateInput, meta: RequestMeta) => {
  const { organizationId } = actor;
  let created;
  try {
    created = await tenantTransaction(organizationId, async (tx) => {
      if (!(await tx.state.findFirst({ where: { id: input.stateId, isActive: true }, select: { id: true } })))
        throw new ApiError(400, "INVALID_STATE", "Choose a state from the list.");
      if (await tx.user.findFirst({ where: { organizationId, email: input.email }, select: { id: true } }))
        throw new ApiError(409, "EMAIL_IN_USE", "This email already has an account. Use another email.");
      const existing = await tx.youTuber.findFirst({
        where: { organizationId, name: { equals: input.name, mode: "insensitive" } },
        select: { id: true, userId: true },
      });
      if (existing?.userId)
        throw new ApiError(409, "YOUTUBER_EXISTS", "A YouTuber with this name already exists. Use a different name.");

      const user = await tx.user.create({
        data: { organizationId, email: input.email, name: input.name, phone: input.phone, role: "YOUTUBER", status: "INVITED" },
        select: { id: true, email: true, name: true },
      });
      const details = { ...input, userId: user.id, isActive: true };
      // A YouTuber already named on leads gets the login, so those leads show on the new dashboard.
      const youTuber = existing
        ? await tx.youTuber.update({ where: { id: existing.id, organizationId }, data: details, select: { id: true } })
        : await tx.youTuber.create({ data: { organizationId, ...details }, select: { id: true } });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorUserId: actor.userId,
          action: "youtuber.created",
          recordType: "YouTuber",
          recordId: youTuber.id,
          metadata: { userId: user.id, linkedExisting: Boolean(existing) },
        },
      });
      return { youTuberId: youTuber.id, user };
    });
  } catch (error) {
    // Emails are unique across all organizations, and another request may have used the name just now.
    if (isUniqueViolation(error))
      throw new ApiError(409, "EMAIL_IN_USE", "This email or name is already in use. Use another one.");
    throw error;
  }
  await sendInvitation(organizationId, created.user, meta, { role: "YOUTUBER" });
  return { id: created.youTuberId };
};

export const resendYouTuberInvite = async (actor: Actor, id: string, meta: RequestMeta) => {
  const user = await tenantTransaction(actor.organizationId, async (tx) => {
    const row = await tx.youTuber.findFirst({
      where: { id, organizationId: actor.organizationId },
      select: { user: { select: { id: true, email: true, name: true, status: true } } },
    });
    if (!row?.user) throw notFound();
    if (row.user.status !== "INVITED")
      throw new ApiError(409, "INVITE_NOT_PENDING", "Only a YouTuber who has not created a password yet can get a new invitation.");
    return row.user;
  });
  await sendInvitation(actor.organizationId, user, meta, { role: "YOUTUBER", resent: true });
};

export const setYouTuberActive = (actor: Actor, id: string, active: boolean) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    const row = await tx.youTuber.findFirst({
      where: { id, organizationId },
      select: { user: { select: { id: true, passwordHash: true } } },
    });
    if (!row?.user) throw notFound();
    const status = !active ? "DISABLED" : row.user.passwordHash ? "ACTIVE" : "INVITED";
    await tx.user.update({ where: { id: row.user.id, organizationId }, data: { status } });
    await tx.youTuber.update({ where: { id, organizationId }, data: { isActive: active }, select: { id: true } });
    if (!active)
      await tx.refreshToken.updateMany({ where: { userId: row.user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: actor.userId,
        action: active ? "youtuber.activated" : "youtuber.deactivated",
        recordType: "YouTuber",
        recordId: id,
        metadata: { userId: row.user.id },
      },
    });
    return { id, status };
  });

const studentSelect = {
  id: true,
  name: true,
  phone: true,
  lifecycleStatus: true,
  createdAt: true,
  state: { select: { name: true } },
  studentProfiles: { where: { cancelledAt: null }, select: { id: true }, take: 1 },
} satisfies Prisma.LeadSelect;

const studentRow = ({ lifecycleStatus, state, studentProfiles, ...lead }: Prisma.LeadGetPayload<{ select: typeof studentSelect }>) => ({
  ...lead,
  state: state?.name ?? null,
  status: studentProfiles.length ? "REGISTERED" : lifecycleStatus,
});

const ownYouTuber = async (tx: Prisma.TransactionClient, { organizationId, userId }: Actor) => {
  const profile = await tx.youTuber.findFirst({
    where: { organizationId, userId, isActive: true, user: { is: { role: "YOUTUBER", status: "ACTIVE" } } },
    select: { id: true, name: true, email: true, phone: true, state: { select: { name: true } } },
  });
  if (!profile) throw new ApiError(403, "FORBIDDEN", "This page is only for YouTubers.");
  return profile;
};

/** One page of the students credited to the signed-in YouTuber, searched by name, phone or email. */
export const listOwnStudents = (actor: Actor, { page, limit, search }: YouTuberListQuery) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { id } = await ownYouTuber(tx, actor);
    // Phones are stored as digits, but people type them with spaces, +91 or a leading 0.
    const digits = search && /^[+\d\s-]+$/.test(search) ? search.replace(/\D/g, "").replace(/^0+/, "") : "";
    const contains = { contains: search, mode: "insensitive" as const };
    const where: Prisma.LeadWhereInput = {
      organizationId: actor.organizationId,
      youTuberId: id,
      deletedAt: null,
      ...(search ? { OR: [{ name: contains }, { email: contains }, ...(digits ? [{ phone: { contains: digits } }] : [])] } : {}),
    };
    const total = await tx.lead.count({ where });
    const rows = await tx.lead.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
      select: studentSelect,
    });
    return { items: rows.map(studentRow), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  });

/** A YouTuber sees only leads credited to them. */
export const youTuberDashboard = (actor: Actor) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const profile = await ownYouTuber(tx, actor);
    const own = { organizationId: actor.organizationId, youTuberId: profile.id, deletedAt: null } satisfies Prisma.LeadWhereInput;
    const registered = { studentProfiles: { some: { cancelledAt: null } } } satisfies Prisma.LeadWhereInput;
    const closed = { lifecycleStatus: { in: ["LOST", "INVALID"] } } satisfies Prisma.LeadWhereInput;
    const total = await tx.lead.count({ where: own });
    const registeredCount = await tx.lead.count({ where: { ...own, ...registered } });
    const notInterested = await tx.lead.count({ where: { ...own, ...closed, NOT: registered } });
    const leads = await tx.lead.findMany({
      where: own,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: RECENT_STUDENTS,
      select: studentSelect,
    });
    return {
      profile: { name: profile.name, email: profile.email, phone: profile.phone, state: profile.state?.name ?? null },
      counts: { total, registered: registeredCount, notInterested, inProgress: total - registeredCount - notInterested },
      leads: leads.map(studentRow),
    };
  });
