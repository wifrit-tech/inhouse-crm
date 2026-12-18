import { createHash } from "node:crypto";
import type { NormalizedExternalLead } from "./schemas.js";

type ExternalLeadKeyInput = {
  platform: NormalizedExternalLead["platform"];
  externalAccountId: string;
  externalLeadId: string;
};

export const buildExternalLeadKey = ({
  platform,
  externalAccountId,
  externalLeadId,
}: ExternalLeadKeyInput): string => {
  const hash = createHash("sha256");
  for (const part of [platform, externalAccountId, externalLeadId]) {
    const bytes = Buffer.from(part, "utf8");
    const length = Buffer.allocUnsafe(4);
    length.writeUInt32BE(bytes.length);
    hash.update(length);
    hash.update(bytes);
  }
  return `v1:${hash.digest("hex")}`;
};
