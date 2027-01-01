-- Settings > Layouts of an INTERNAL workspace: which columns a list page shows, and in which order.
-- Adds one empty table. No existing table, column, index or row changes. While nothing is published, every page is as before.
-- rollback.sql in this folder undoes it. Take a backup first.
CREATE TABLE "PageLayout" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  -- The key in PAGE_LAYOUTS (packages/shared/src/layouts.ts).
  "page" VARCHAR(40) NOT NULL,
  -- Lists of {key, shown}. Only people who manage layouts see the draft.
  "draft" JSONB,
  "published" JSONB,
  -- Grows with every change and never starts again, so a page that was opened earlier cannot overwrite a newer change.
  "version" INTEGER NOT NULL DEFAULT 0,
  "publishedAt" TIMESTAMP(3),
  "publishedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PageLayout_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PageLayout_published_check" CHECK (("published" IS NULL) = ("publishedAt" IS NULL) AND ("published" IS NULL) = ("publishedById" IS NULL)),
  CONSTRAINT "PageLayout_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PageLayout_publishedById_organizationId_fkey" FOREIGN KEY ("publishedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PageLayout_organizationId_page_key" ON "PageLayout"("organizationId", "page");

ALTER TABLE "PageLayout" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PageLayout" FORCE ROW LEVEL SECURITY;
CREATE POLICY page_layout_isolation ON "PageLayout" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());

-- The app can never delete a layout or move it to another page. A reset empties it.
REVOKE ALL ON TABLE "PageLayout" FROM crm_app;
GRANT SELECT, INSERT ON TABLE "PageLayout" TO crm_app;
GRANT UPDATE ("draft", "published", "version", "publishedAt", "publishedById", "updatedAt") ON TABLE "PageLayout" TO crm_app;
