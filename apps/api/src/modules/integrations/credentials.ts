import { encryptSecret } from "../../lib/mfa.js";

export const encryptIntegrationCredentials = (credentials: {
  secret?: string;
  accessToken?: string;
}) => ({
  ...(credentials.secret !== undefined
    ? { secretEncrypted: encryptSecret(credentials.secret) }
    : {}),
  ...(credentials.accessToken !== undefined
    ? { accessTokenEncrypted: encryptSecret(credentials.accessToken) }
    : {}),
});
