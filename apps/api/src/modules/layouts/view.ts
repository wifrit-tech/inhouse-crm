import { fieldColumnKey, fieldIdOf, layoutPage, mergeOrder, type LayoutPageKey, type ListLayout, type SavedColumn } from "@crm/shared";
import type { Request } from "express";
import { z } from "zod";
import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import { getUserEffectivePermissionScope } from "../../lib/access/effective-permissions.js";
import { tenantTransaction } from "../../lib/prisma.js";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { listActiveFields, readListValues, type FieldDefinition } from "../custom-fields/values.js";

/**
 * What the list pages and exports need from Settings > Layouts. Every caller has already checked who asks and which rows
 * they may see. A layout never adds a row, and it is not a permission: hidden columns of the CRM stay in the answer.
 */
type Tx = Prisma.TransactionClient;
/** Whoever may change or publish layouts may see a draft. */
export const LAYOUT_PERMISSIONS = ["layouts:edit", "layouts:publish"] as const;

const savedColumns = z.array(z.object({ key: z.string().min(1).max(80), shown: z.boolean() })).min(1);
/** A damaged value counts as no layout, so the page keeps its original columns. */
export const readSaved = (value: unknown): SavedColumn[] | null => savedColumns.safeParse(value).data ?? null;

/** The columns of a page in their original order. Custom fields come last, but before the buttons of a row. */
const originalOrder = (page: LayoutPageKey, fields: FieldDefinition[]) => {
  const columns = layoutPage(page).columns, end = columns.at(-1)?.fixed ? columns.length - 1 : columns.length;
  const keys = columns.map(({ key }) => key);
  return [...keys.slice(0, end), ...fields.map(({ id }) => fieldColumnKey(id)), ...keys.slice(end)];
};

/**
 * Every column a page has now, in the saved order. One that is not in the saved layout is new: the CRM's own are shown at
 * their original place, and custom fields stay hidden until somebody turns them on. Saved ones that no longer exist are left out.
 */
export const arrangeSaved = (page: LayoutPageKey, saved: SavedColumn[] | null, fields: FieldDefinition[]) => {
  const all = originalOrder(page, fields), shown = new Map(saved?.map((column) => [column.key, column.shown]));
  const fixed = new Set(layoutPage(page).columns.filter((column) => column.fixed).map(({ key }) => key));
  return mergeOrder(all, [...shown.keys()].filter((key) => all.includes(key)))
    .map((key) => ({ key, shown: fixed.has(key) || (shown.get(key) ?? fieldIdOf(key) === null), isNew: saved !== null && !shown.has(key) }));
};

export const toListLayout = (page: LayoutPageKey, saved: SavedColumn[], fields: FieldDefinition[]): ListLayout => {
  const columns = arrangeSaved(page, saved, fields), order = columns.filter(({ shown }) => shown).map(({ key }) => key);
  return {
    order,
    hidden: columns.filter(({ key, shown }) => !shown && fieldIdOf(key) === null).map(({ key }) => key),
    fields: fields.filter(({ id }) => order.includes(fieldColumnKey(id))).map(({ id, label, type, options }) => ({ id, label, type, options })),
  };
};

const isInternal = (req: Request) => (req as AuthRequest).workspaceType === "INTERNAL";

/** `?layout=draft` is the preview. Without the permission, the published layout is used. */
const wantsDraft = async (req: Request) => {
  if (req.query.layout !== "draft") return false;
  const { organizationId, userId } = (req as AuthRequest).auth!;
  return tenantTransaction(organizationId, async (tx) => {
    for (const permission of LAYOUT_PERMISSIONS)
      if ((await getUserEffectivePermissionScope(tx as unknown as PrismaClient, organizationId, userId, permission)) === "ALL") return true;
    return false;
  });
};

/** Nothing for other workspaces, which never read the table, and nothing when the layout cannot be read: the list must still open. */
const readLayout = async <T>(req: Request, page: LayoutPageKey, canPreview: boolean, use: (tx: Tx, organizationId: string, saved: SavedColumn[]) => Promise<T>): Promise<T | null> => {
  if (!isInternal(req)) return null;
  const { organizationId } = (req as AuthRequest).auth!;
  try {
    const column = canPreview && (await wantsDraft(req)) ? "draft" : "published";
    return await tenantTransaction(organizationId, async (tx) => {
      const row = await tx.pageLayout.findUnique({ where: { organizationId_page: { organizationId, page } }, select: { draft: true, published: true } });
      const saved = readSaved(row?.[column]) ?? readSaved(row?.published);
      return saved && use(tx, organizationId, saved);
    });
  } catch (error) {
    console.error("LAYOUT_READ_FAILED", { page, code: (error as { code?: unknown })?.code ?? "UNKNOWN" });
    return null;
  }
};

/** For a list without custom columns. Empty while nothing is published, so the answer is the same as without layouts. */
export const layoutMeta = async (req: Request, page: LayoutPageKey): Promise<{ layout?: ListLayout }> => {
  const layout = await readLayout(req, page, false, async (_tx, _organizationId, saved) => toListLayout(page, saved, []));
  return layout ? { layout } : {};
};

/** For a list that can show custom fields. Their values are read only for these rows and only for the shown fields. */
export const withListLayout = async <Row extends { id: string }>(req: Request, page: LayoutPageKey, rows: Row[]) => {
  const form = layoutPage(page).customForm;
  const result = await readLayout(req, page, true, async (tx, organizationId, saved) => {
    // A layout without a custom column needs no further query.
    const wanted = form && saved.some(({ key, shown }) => shown && fieldIdOf(key) !== null);
    const layout = toListLayout(page, saved, wanted ? await listActiveFields(tx, organizationId, form) : []);
    const values = layout.fields.length ? await readListValues(tx, organizationId, form!, rows.map(({ id }) => id), layout.fields.map(({ id }) => id)) : null;
    return { layout, values };
  });
  if (!result) return { rows, meta: {} };
  const { layout, values } = result;
  return { rows: values ? rows.map((row) => ({ ...row, customValues: values.get(row.id) ?? {} })) : rows, meta: { layout } };
};

/** The columns an export leaves out, whatever the page asks for. */
export const hiddenExportColumns = async (req: Request, page: LayoutPageKey): Promise<string[]> => {
  const { layout } = await layoutMeta(req, page);
  return layoutPage(page).columns.filter(({ key }) => layout?.hidden.includes(key)).flatMap(({ key, exportKeys }) => exportKeys ?? [key]);
};
