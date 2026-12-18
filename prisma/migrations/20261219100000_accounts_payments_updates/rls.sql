ALTER TABLE "PaymentProof" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentProof" FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_proof_organization_isolation ON "PaymentProof"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "PaymentProof" TO crm_app;

ALTER TABLE "PaymentVerification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentVerification" FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_verification_select_organization ON "PaymentVerification"
  FOR SELECT USING ("organizationId" = public.crm_current_organization_id());
CREATE POLICY payment_verification_insert_organization ON "PaymentVerification"
  FOR INSERT WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT ON TABLE "PaymentVerification" TO crm_app;

ALTER TABLE "PaymentLedger" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentLedger" FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_ledger_organization_isolation ON "PaymentLedger"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "PaymentLedger" TO crm_app;

ALTER TABLE "StudentUpdate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StudentUpdate" FORCE ROW LEVEL SECURITY;
CREATE POLICY student_update_organization_isolation ON "StudentUpdate"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "StudentUpdate" TO crm_app;