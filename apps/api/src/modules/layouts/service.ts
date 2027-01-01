import { fieldColumnKey, LAYOUT_PAGE_KEYS, layoutPage, type LayoutPageKey, type SavedColumn } from "@crm/shared";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { listActiveFields, type FieldDefinition } from "../custom-fields/values.js";
import { arrangeSaved, readSaved, toListLayout } from "./view.js";

type Tx = Prisma.TransactionClient;
export type LayoutActor = { organizationId: string; userId: string; ipAddress?: string; userAgent?: string };

/** The `version` the layout was read with. 0 means it was never changed. */
const version = z.number().int().min(0);
export const layoutPageSchema = z.enum(LAYOUT_PAGE_KEYS as [LayoutPageKey, ...LayoutPageKey[]]);
export const layoutVersionSchema = z.object({ version }).strict();
export const draftSchema = z
  .object({
    /** Every column of the page in its new order. */
    columns: z.array(z.object({ key: z.string().min(1).max(80), shown: z.boolean() }).strict()).min(1).max(100)
      .refine((columns) => new Set(columns.map(({ key }) => key)).size === columns.length, "Each column can be in the list only once."),
    version,
  })
  .strict();

const layoutSelect = { page: true, draft: true, published: true, version: true, publishedAt: true, publishedBy: { select: { name: true } } } satisfies Prisma.PageLayoutSelect;
type LayoutRow = Prisma.PageLayoutGetPayload<{ select: typeof layoutSelect }>;
type Fields = Record<"LEAD" | "APPLICATION", FieldDefinition[]>;
const fieldsOf = (page: LayoutPageKey, fields: Fields) => { const form = layoutPage(page).customForm; return form ? fields[form] : []; };
const labelOf = (page: LayoutPageKey, fields: FieldDefinition[], key: string) =>
  layoutPage(page).columns.find((column) => column.key === key)?.label ?? fields.find(({ id }) => fieldColumnKey(id) === key)?.label ?? key;

const presentPage = (page: LayoutPageKey, row: LayoutRow | undefined, fields: FieldDefinition[]) => {
  const { label, path, columns, hasNumbers, hasExport, customForm } = layoutPage(page);
  const draft = readSaved(row?.draft), published = readSaved(row?.published);
  return {
    key: page,
    label,
    path,
    hasNumbers: Boolean(hasNumbers),
    hasExport: Boolean(hasExport),
    hasCustomFields: Boolean(customForm),
    version: row?.version ?? 0,
    hasDraft: draft !== null,
    isPublished: published !== null,
    publishedAt: published && row!.publishedAt,
    publishedBy: (published && row!.publishedBy?.name) ?? null,
    /** The draft, or else what everybody sees now. */
    columns: arrangeSaved(page, draft ?? published, fields).map((column) => ({
      ...column,
      label: labelOf(page, fields, column.key),
      isFixed: columns.some(({ key, fixed }) => key === column.key && fixed),
      isCustom: fields.some(({ id }) => fieldColumnKey(id) === column.key),
    })),
    /** For the preview, in the form a list receives. */
    draftLayout: draft && toListLayout(page, draft, fields),
  };
};

const readFields = async (tx: Tx, organizationId: string): Promise<Fields> => ({
  LEAD: await listActiveFields(tx, organizationId, "LEAD"),
  APPLICATION: await listActiveFields(tx, organizationId, "APPLICATION"),
});
const readRow = async (tx: Tx, organizationId: string, page: LayoutPageKey) =>
  (await tx.pageLayout.findUnique({ where: { organizationId_page: { organizationId, page } }, select: layoutSelect })) ?? undefined;

export const listLayouts = (organizationId: string) =>
  tenantTransaction(organizationId, async (tx) => {
    const rows = await tx.pageLayout.findMany({ where: { organizationId }, select: layoutSelect }), fields = await readFields(tx, organizationId);
    return LAYOUT_PAGE_KEYS.map((page) => presentPage(page, rows.find((row) => row.page === page), fieldsOf(page, fields)));
  });

type State = { draft: SavedColumn[] | null; published: SavedColumn[] | null };
type Change = {
  /** Null while the page was never changed. */
  state: State;
  fields: FieldDefinition[];
};
/** What is different afterwards. Undefined leaves everything as it is. */
type Result = { action: "draft_saved" | "draft_discarded" | "published" | "reset"; next: Partial<State>; before: SavedColumn[] | null; after: SavedColumn[] | null } | undefined;

/** Changes of one page wait for each other, and each must know the newest version. */
const changeLayout = (actor: LayoutActor, page: LayoutPageKey, seenVersion: number, run: (change: Change) => Result) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`page-layout:${organizationId}:${page}`}, 0))`;
    const row = await readRow(tx, organizationId, page), fields = fieldsOf(page, await readFields(tx, organizationId));
    if ((row?.version ?? 0) !== seenVersion)
      throw new ApiError(409, "LAYOUT_CHANGED", "Somebody else changed this layout. Load the latest version, then make your change again.");
    const result = run({ state: { draft: readSaved(row?.draft), published: readSaved(row?.published) }, fields });
    if (!result) return presentPage(page, row, fields);

    const { action, next, before, after } = result;
    const stored = (value: SavedColumn[] | null) => value ?? Prisma.DbNull;
    const data = {
      version: seenVersion + 1,
      ...(next.draft !== undefined ? { draft: stored(next.draft) } : {}),
      ...(next.published !== undefined
        ? { published: stored(next.published), publishedAt: next.published && new Date(), publishedById: next.published && actor.userId } : {}),
    };
    if (row) await tx.pageLayout.update({ where: { organizationId_page: { organizationId, page } }, data, select: { id: true } });
    else await tx.pageLayout.create({ data: { ...data, organizationId, page }, select: { id: true } });
    const view = (saved: SavedColumn[] | null) => {
      if (!saved) return null;
      const columns = arrangeSaved(page, saved, fields), labels = (shown: boolean) => columns.filter((column) => column.shown === shown).map(({ key }) => labelOf(page, fields, key));
      return { shown: labels(true), hidden: labels(false) };
    };
    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: actor.userId,
        action: `layout.${action}`,
        recordType: "PageLayout",
        recordId: page,
        metadata: { page: layoutPage(page).label, oldValue: view(before), newValue: view(after) } as Prisma.InputJsonObject,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      },
    });
    return presentPage(page, await readRow(tx, organizationId, page), fields);
  });

/** Nobody but the people who manage layouts sees a draft. */
export const saveDraft = (actor: LayoutActor, page: LayoutPageKey, { columns, version: seen }: z.output<typeof draftSchema>) =>
  changeLayout(actor, page, seen, ({ state, fields }) => {
    const known = arrangeSaved(page, null, fields).map(({ key }) => key);
    // A custom field was added or deleted meanwhile.
    if (columns.length !== known.length || columns.some(({ key }) => !known.includes(key)))
      throw new ApiError(409, "LAYOUT_CHANGED", "The columns of this page have changed. Load the latest version, then make your change again.");
    const fixed = layoutPage(page).columns.find(({ key, fixed: isFixed }) => isFixed && columns.some((column) => column.key === key && !column.shown));
    if (fixed) throw new ApiError(400, "COLUMN_FIXED", `"${fixed.label}" is always shown. You can move it, but not hide it.`);
    const draft = columns.map(({ key, shown }) => ({ key, shown }));
    return { action: "draft_saved", next: { draft }, before: state.draft ?? state.published, after: draft };
  });

const noDraft = () => new ApiError(409, "NO_DRAFT", "There is no draft for this page. Save your changes first.");

export const discardDraft = (actor: LayoutActor, page: LayoutPageKey, seen: number) =>
  changeLayout(actor, page, seen, ({ state: { draft, published } }) => {
    if (!draft) throw noDraft();
    return { action: "draft_discarded", next: { draft: null }, before: draft, after: published };
  });

/** From now on everybody who may open the page sees the draft. */
export const publishLayout = (actor: LayoutActor, page: LayoutPageKey, seen: number) =>
  changeLayout(actor, page, seen, ({ state: { draft, published } }) => {
    if (!draft) throw noDraft();
    return { action: "published", next: { draft: null, published: draft }, before: published, after: draft };
  });

/** The page gets its original columns back. The draft is removed too. */
export const resetLayout = (actor: LayoutActor, page: LayoutPageKey, seen: number) =>
  changeLayout(actor, page, seen, ({ state: { draft, published } }) =>
    draft || published ? { action: "reset", next: { draft: null, published: null }, before: published ?? draft, after: null } : undefined);
