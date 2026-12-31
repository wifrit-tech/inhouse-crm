import { z } from "zod";
import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { ApiError } from "../../lib/errors.js";
import { findTranslations } from "./list.js";

type Tx = PrismaClient;
interface Actor { organizationId: string; userId: string }

/** Translators are lookup values, so an admin can rename or deactivate them under Org Hub, Lookups. */
export const TRANSLATOR_CATEGORY = "translator";

const applicationIds = z.array(z.string().trim().min(1).max(128)).min(1).max(100).transform((ids) => [...new Set(ids)]);
export const applySchema = z
  .object({ applicationIds, translatorId: z.string().trim().min(1).max(128), remarks: z.string().trim().max(500).nullable().optional() })
  .strict();
export const receiveSchema = z.object({ applicationIds }).strict();
/** The status on the screen, so that a second click cannot undo two steps. */
export const undoSchema = z.object({ from: z.enum(["APPLIED", "RECEIVED"]) }).strict();

const changed = () =>
  new ApiError(409, "TRANSLATION_CHANGED", "Some students have changed since the list was loaded. Refresh the list and try again.");

/** Two people working on the same student wait for each other here. */
const lock = (tx: Tx, organizationId: string, ids: readonly string[]) => tx.$queryRaw`
  SELECT "id" FROM "CollegeApplication"
  WHERE "organizationId" = ${organizationId} AND "id" IN (${Prisma.join([...ids])})
  ORDER BY "id" FOR UPDATE`;

const audit = (tx: Tx, actor: Actor, action: string, ids: readonly string[], metadata: (id: string) => Record<string, string>) =>
  tx.auditLog.createMany({
    data: ids.map((id) => ({
      organizationId: actor.organizationId, actorUserId: actor.userId, action, recordType: "CollegeApplication", recordId: id, metadata: metadata(id),
    })),
  });

/** Either every selected student is sent to the translator, or none. */
export const applyTranslation = (actor: Actor, input: z.infer<typeof applySchema>) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId, userId } = actor;
    const translator = await tx.lookupValue.findFirst({
      where: { id: input.translatorId, organizationId, category: TRANSLATOR_CATEGORY, isActive: true },
      select: { id: true, label: true },
    });
    if (!translator) throw new ApiError(400, "VALIDATION_ERROR", "Choose an active translator from the list.");
    await lock(tx, organizationId, input.applicationIds);
    const rows = await findTranslations(tx, organizationId, input.applicationIds);
    if (rows.length !== input.applicationIds.length || rows.some(({ status }) => status !== "PENDING")) throw changed();
    await tx.documentTranslation.createMany({
      data: input.applicationIds.map((applicationId) => ({
        organizationId, applicationId, translatorId: translator.id, remarks: input.remarks || null, appliedById: userId,
      })),
    });
    await audit(tx, actor, "translation.applied", input.applicationIds, () => ({ translator: translator.label }));
    return { count: input.applicationIds.length };
  });

export const receiveTranslation = (actor: Actor, input: z.infer<typeof receiveSchema>) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId, userId } = actor;
    await lock(tx, organizationId, input.applicationIds);
    const rows = await findTranslations(tx, organizationId, input.applicationIds);
    if (rows.length !== input.applicationIds.length || rows.some(({ status }) => status !== "APPLIED")) throw changed();
    await tx.documentTranslation.updateMany({
      where: { organizationId, applicationId: { in: input.applicationIds }, status: "APPLIED" },
      data: { status: "RECEIVED", receivedAt: new Date(), receivedById: userId },
    });
    const translators = new Map(rows.map(({ applicationId, translator }) => [applicationId, translator ?? ""]));
    await audit(tx, actor, "translation.received", input.applicationIds, (id) => ({ translator: translators.get(id)! }));
    return { count: input.applicationIds.length };
  });

/** Corrects a mistake: Received goes back to Applied, and Applied back to Pending. The history keeps every step. */
export const undoTranslation = (actor: Actor, applicationId: string, { from }: z.infer<typeof undoSchema>) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    await lock(tx, organizationId, [applicationId]);
    const [row] = await findTranslations(tx, organizationId, [applicationId]);
    if (!row) throw new ApiError(404, "NOT_FOUND", "This student is not on the translation list.");
    if (row.status !== from) throw changed();
    if (from === "RECEIVED")
      await tx.documentTranslation.updateMany({ where: { organizationId, applicationId }, data: { status: "APPLIED", receivedAt: null, receivedById: null } });
    else await tx.documentTranslation.deleteMany({ where: { organizationId, applicationId } });
    const to = from === "RECEIVED" ? "APPLIED" : "PENDING";
    await audit(tx, actor, "translation.undone", [applicationId], () => ({ from, to, translator: row.translator ?? "" }));
    return { applicationId, status: to };
  });

export const translationDetail = (organizationId: string, applicationId: string) =>
  tenantTransaction(organizationId, async (tx) => {
    const [row] = await findTranslations(tx, organizationId, [applicationId]);
    if (!row) throw new ApiError(404, "NOT_FOUND", "This student is not on the translation list.");
    const translation = await tx.documentTranslation.findFirst({ where: { organizationId, applicationId }, select: { remarks: true } });
    const documents = await tx.studentDocument.findMany({
      where: { organizationId, studentId: row.studentId },
      orderBy: { createdAt: "desc" },
      select: { id: true, fileName: true, mimeType: true, version: true, createdAt: true, docType: { select: { label: true } }, status: { select: { code: true, label: true } } },
    });
    const history = await tx.auditLog.findMany({
      where: { organizationId, recordType: "CollegeApplication", recordId: applicationId, action: { startsWith: "translation." } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
      select: { id: true, action: true, metadata: true, createdAt: true, actor: { select: { name: true } } },
    });
    return {
      ...row,
      remarks: translation?.remarks ?? null,
      documents: documents.map(({ docType, ...document }) => ({ ...document, type: docType?.label ?? null })),
      history: history.map(({ actor, ...entry }) => ({ ...entry, actor: actor?.name ?? null })),
    };
  });

/** Names for the filters. Inactive translators stay available for filtering older records. */
export const translationReferenceData = (organizationId: string) =>
  tenantTransaction(organizationId, async (tx) => {
    const byName = [{ name: "asc" as const }, { id: "asc" as const }];
    const translators = await tx.lookupValue.findMany({
      where: { organizationId, category: TRANSLATOR_CATEGORY },
      orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
      select: { id: true, label: true, isActive: true },
    });
    const branches = await tx.branch.findMany({ where: { organizationId }, orderBy: { branchName: "asc" }, select: { id: true, branchName: true } });
    return {
      translators: translators.map(({ label, ...translator }) => ({ ...translator, name: label })),
      branches: branches.map(({ id, branchName }) => ({ id, name: branchName })),
      colleges: await tx.college.findMany({ where: { organizationId }, orderBy: byName, select: { id: true, name: true, country: true, collegeType: true } }),
      counsellors: await tx.user.findMany({
        where: { organizationId, assignedLeads: { some: { studentProfiles: { some: {} } } } }, orderBy: byName, select: { id: true, name: true },
      }),
    };
  });
