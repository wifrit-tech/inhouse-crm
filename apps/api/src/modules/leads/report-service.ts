import type { z } from "zod";
import {
  LEAD_SOURCE_VALUES,
  normalizeLeadPhone,
  type LEAD_REPORT_SORT_VALUES,
  type LEAD_REPORT_STATUS_VALUES,
  type leadReportQuerySchema,
} from "@crm/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { builtInSourceNames } from "./lead-options.js";
import { leadScopeWhere, type RequestActor } from "./service.js";

export type LeadReportStatus = (typeof LEAD_REPORT_STATUS_VALUES)[number];
export type LeadReportFilters = Omit<z.infer<typeof leadReportQuerySchema>, "page" | "limit">;
type LifecycleStatus = Prisma.LeadGetPayload<{ select: { lifecycleStatus: true } }>["lifecycleStatus"];
type SourceKind = (typeof LEAD_SOURCE_VALUES)[number];

/** Read more rows than this in one query and a large export would hold the transaction too long. */
const READ_SIZE = 5000;

const SOURCE_LABELS: Record<SourceKind, string> = {
  MANUAL: "Manual",
  WEBSITE: "Website",
  ADS: "Ads",
  WHATSAPP: "WhatsApp",
  META_ADS: "Meta Ads",
  REFERRAL: "Referral",
  OTHER: "Other",
};

// Registering a student does not change the lead's own status, so an active registration is checked first.
const ACTIVE_STUDENT = { cancelledAt: null };
const REGISTERED: Prisma.LeadWhereInput = {
  OR: [{ lifecycleStatus: "CONVERTED" }, { studentProfiles: { some: ACTIVE_STUDENT } }],
};
const GROUPS: Record<Exclude<LeadReportStatus, "REGISTERED">, LifecycleStatus[]> = {
  UNTOUCHED: ["NEW"],
  FOLLOW_UP: ["CONTACTED", "QUALIFIED", "FOLLOW_UP", "NOT_SURE"],
  CANCELLED: ["LOST", "INVALID"],
};

const statusWhere = (status: LeadReportStatus): Prisma.LeadWhereInput =>
  status === "REGISTERED"
    ? REGISTERED
    : { lifecycleStatus: { in: GROUPS[status] }, studentProfiles: { none: ACTIVE_STUDENT } };

export const reportStatus = (lifecycleStatus: LifecycleStatus, registered: boolean): LeadReportStatus => {
  if (registered || lifecycleStatus === "CONVERTED") return "REGISTERED";
  if (GROUPS.UNTOUCHED.includes(lifecycleStatus)) return "UNTOUCHED";
  return GROUPS.CANCELLED.includes(lifecycleStatus) ? "CANCELLED" : "FOLLOW_UP";
};

const sourceWhere = (value: string): Prisma.LeadWhereInput => {
  const [type, ...rest] = value.split(":");
  const wanted = rest.join(":");
  if (type === "id") return { sourceId: wanted };
  const kind = LEAD_SOURCE_VALUES.find((item) => type === "kind" && item === wanted);
  // An unknown source matches nothing, instead of silently showing every lead.
  return kind ? { sourceId: null, source: kind } : { id: { in: [] } };
};

/** Midnight in India, which has no daylight saving. */
const indiaMidnight = (day: string, addDays = 0) =>
  new Date(new Date(`${day}T00:00:00+05:30`).getTime() + addDays * 24 * 60 * 60 * 1000);

const searchWhere = (search: string): Prisma.LeadWhereInput => {
  const digits = normalizeLeadPhone(search);
  const contains = { contains: search, mode: "insensitive" as const };
  return {
    OR: [
      { name: contains },
      { parentName: contains },
      { phone: { contains: search } },
      ...(digits ? [{ normalizedPhone: { contains: digits } }] : []),
      // The screen shows the last 8 characters of the ID.
      ...(/^[a-z0-9-]{8,}$/i.test(search) ? [{ id: { endsWith: search.toLowerCase() } }] : []),
    ],
  };
};

export const reportConditions = (f: LeadReportFilters): Prisma.LeadWhereInput[] => [
  ...(f.search ? [searchWhere(f.search)] : []),
  ...(f.sources?.length ? [{ OR: f.sources.map(sourceWhere) }] : []),
  ...(f.branchIds?.length ? [{ branchId: { in: f.branchIds } }] : []),
  ...(f.counsellorIds?.length
    ? [{ OR: f.counsellorIds.map((id) => ({ assignedToId: id === "NONE" ? null : id })) }]
    : []),
  ...(f.stateIds?.length ? [{ stateId: { in: f.stateIds } }] : []),
  ...(f.statuses?.length ? [{ OR: f.statuses.map(statusWhere) }] : []),
  ...(f.from ? [{ createdAt: { gte: indiaMidnight(f.from) } }] : []),
  ...(f.to ? [{ createdAt: { lt: indiaMidnight(f.to, 1) } }] : []),
];

const orderBy = (
  key: (typeof LEAD_REPORT_SORT_VALUES)[number],
  order: Prisma.SortOrder,
): Prisma.LeadOrderByWithRelationInput[] => {
  const emptyLast = { sort: order, nulls: "last" as const };
  const chosen: Record<typeof key, Prisma.LeadOrderByWithRelationInput[]> = {
    counsellor: [{ assignedTo: { name: order } }],
    source: [{ sourceRecord: { name: order } }, { source: emptyLast }],
    branch: [{ branch: { branchName: order } }],
    name: [{ name: order }],
    fatherName: [{ parentName: emptyLast }],
    phone: [{ phone: emptyLast }],
    country: [{ country: { name: order } }],
    state: [{ state: { name: order } }],
    createdAt: [{ createdAt: order }],
    // Groups registered leads together, because their own status can be anything.
    status: [{ studentProfiles: { _count: order } }, { lifecycleStatus: order }],
  };
  // The ID keeps the order steady, so no lead is repeated or missed between pages.
  return [...chosen[key], ...(key === "createdAt" ? [] : [{ createdAt: "desc" as const }]), { id: "asc" }];
};

const rowSelect = {
  id: true,
  name: true,
  parentName: true,
  phone: true,
  source: true,
  lifecycleStatus: true,
  statusOption: { select: { code: true, label: true } },
  createdAt: true,
  assignedTo: { select: { name: true } },
  sourceRecord: { select: { name: true } },
  branch: { select: { branchName: true } },
  country: { select: { name: true } },
  state: { select: { name: true } },
  studentProfiles: { where: ACTIVE_STUDENT, select: { id: true } },
} satisfies Prisma.LeadSelect;

/** The current name of a built-in source, which an admin may have renamed. */
const sourceLabel = (names: Map<string, string>, source: SourceKind) => names.get(source) ?? SOURCE_LABELS[source];

const toRow = (lead: Prisma.LeadGetPayload<{ select: typeof rowSelect }>, sourceNames: Map<string, string>) => ({
  id: lead.id,
  counsellor: lead.assignedTo?.name ?? null,
  source: lead.sourceRecord?.name ?? (lead.source ? sourceLabel(sourceNames, lead.source) : null),
  branch: lead.branch?.branchName ?? null,
  name: lead.name,
  fatherName: lead.parentName,
  phone: lead.phone,
  country: lead.country?.name ?? null,
  state: lead.state?.name ?? null,
  createdAt: lead.createdAt,
  status: reportStatus(lead.lifecycleStatus, lead.studentProfiles.length > 0),
  leadStatus: lead.lifecycleStatus,
  ...(lead.statusOption ? { statusOption: lead.statusOption } : {}),
});
export type LeadReportRow = ReturnType<typeof toRow>;

const visibleLeads = async (tx: Prisma.TransactionClient, actor: RequestActor): Promise<Prisma.LeadWhereInput> => ({
  organizationId: actor.organizationId,
  deletedAt: null,
  AND: [await leadScopeWhere(tx, actor)],
});

export const getLeadReport = (actor: RequestActor, input: z.infer<typeof leadReportQuerySchema>) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const where: Prisma.LeadWhereInput = { AND: [await visibleLeads(tx, actor), ...reportConditions(input)] };
    const total = await tx.lead.count({ where });
    const open = await tx.lead.groupBy({
      by: ["lifecycleStatus"],
      where: { AND: [where, { NOT: REGISTERED }] },
      _count: { _all: true },
    });
    const items = await tx.lead.findMany({
      where,
      select: rowSelect,
      orderBy: orderBy(input.sortBy, input.sortOrder),
      skip: (input.page - 1) * input.limit,
      take: input.limit,
    });
    const summary = { total, followUp: 0, untouched: 0, registered: total, cancelled: 0 };
    for (const { lifecycleStatus, _count } of open) {
      const group = reportStatus(lifecycleStatus, false);
      summary.registered -= _count._all;
      if (group === "UNTOUCHED") summary.untouched += _count._all;
      else if (group === "CANCELLED") summary.cancelled += _count._all;
      else summary.followUp += _count._all;
    }
    const sourceNames = await builtInSourceNames(tx, actor.organizationId);
    return { items: items.map((lead) => toRow(lead, sourceNames)), total, page: input.page, limit: input.limit, summary };
  });

/** Names for the filters. Only the ones used by leads this user may see. */
export const getLeadReportOptions = (actor: RequestActor) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const visible = await visibleLeads(tx, actor);
    const { organizationId } = actor;
    const some = { some: visible };
    const sources = await tx.leadSource.findMany({
      where: { organizationId, leads: some },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    });
    const kinds = await tx.lead.groupBy({
      by: ["source"],
      where: { AND: [visible, { sourceId: null, source: { not: null } }] },
    });
    const sourceNames = await builtInSourceNames(tx, organizationId);
    const branches = await tx.branch.findMany({
      where: { organizationId, leads: some },
      orderBy: { branchName: "asc" },
      select: { id: true, branchName: true },
    });
    const counsellors = await tx.user.findMany({
      where: { organizationId, assignedLeads: some },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true, name: true },
    });
    const states = await tx.state.findMany({
      where: { leads: some },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    });
    return {
      sources: [
        ...sources.map(({ id, name }) => ({ id: `id:${id}`, name })),
        ...kinds.flatMap(({ source }) => (source ? [{ id: `kind:${source}`, name: sourceLabel(sourceNames, source) }] : [])),
      ].sort((a, b) => a.name.localeCompare(b.name)),
      branches: branches.map(({ id, branchName }) => ({ id, name: branchName })),
      counsellors,
      states,
    };
  });

/**
 * Every matching lead in the chosen order, for a file. Exporting can be allowed for fewer leads than reading, so both
 * limits apply. Returns only the total when there are more than `maxRows`.
 */
export const readReportRows = async (
  actor: RequestActor,
  exportScope: RequestActor["scope"],
  input: LeadReportFilters & { page?: number; limit: number },
  maxRows: number,
): Promise<{ total: number; rows: LeadReportRow[] }> => {
  const matching = async (tx: Prisma.TransactionClient): Promise<Prisma.LeadWhereInput> => ({
    AND: [await visibleLeads(tx, actor), await leadScopeWhere(tx, { ...actor, scope: exportScope }), ...reportConditions(input)],
  });
  const ids = await tenantTransaction(actor.organizationId, async (tx) => {
    const leads = await tx.lead.findMany({
      where: await matching(tx),
      select: { id: true },
      orderBy: orderBy(input.sortBy, input.sortOrder),
      ...(input.page ? { skip: (input.page - 1) * input.limit, take: input.limit } : { take: maxRows + 1 }),
    });
    return leads.map(({ id }) => id);
  });
  if (ids.length > maxRows) return { total: ids.length, rows: [] };
  const sourceNames = await tenantTransaction(actor.organizationId, (tx) => builtInSourceNames(tx, actor.organizationId));
  const rows: LeadReportRow[] = [];
  for (let start = 0; start < ids.length; start += READ_SIZE) {
    const part = ids.slice(start, start + READ_SIZE);
    const found = await tenantTransaction(actor.organizationId, async (tx) =>
      tx.lead.findMany({ where: { AND: [await matching(tx), { id: { in: part } }] }, select: rowSelect }));
    const byId = new Map(found.map((lead) => [lead.id, lead]));
    // A lead changed during the export may no longer match, and is left out.
    for (const id of part) {
      const lead = byId.get(id);
      if (lead) rows.push(toRow(lead, sourceNames));
    }
  }
  return { total: rows.length, rows };
};
