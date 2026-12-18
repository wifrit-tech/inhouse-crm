import { tenantPrisma, runWithTenant } from "./prisma.js";
export async function writeAudit(input: {
  organizationId: string;
  actorUserId?: string;
  action: string;
  recordType?: string;
  recordId?: string;
  metadata?: unknown;
  ipAddress?: string;
  userAgent?: string;
}) {
  await runWithTenant(input.organizationId, async () => {
    await tenantPrisma.auditLog.create({
      data: {
        organizationId: input.organizationId,
        actorUserId: input.actorUserId,
        action: input.action,
        recordType: input.recordType,
        recordId: input.recordId,
        metadata: input.metadata as never,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
      },
    });
  });
}
