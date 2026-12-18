import "dotenv/config";
import {
  assertIntegrationSeedAllowed,
  IntegrationSeedError,
  parseIntegrationSeedInput,
  seedIntegrationConnection,
} from "../src/modules/integrations/integration-seed.js";

const safeMessages: Record<string, string> = {
  INTEGRATION_SEED_DISABLED_IN_PRODUCTION:
    "Integration connection seeding is disabled in production.",
  INVALID_ARGUMENTS:
    "Invalid seed arguments. Use documented --option value pairs.",
  MISSING_REQUIRED_INPUT:
    "Missing a required integration connection seed input.",
  INVALID_PLATFORM: "Platform must be META, GOOGLE, or WHATSAPP.",
  INVALID_CREDENTIAL_INPUT: "Credential inputs must not be empty.",
  PROVIDER_ACCOUNT_ALREADY_CONNECTED:
    "This provider account is already connected to another organization.",
};

const main = async () => {
  let client: typeof import("../src/lib/prisma.js").prisma | undefined;
  try {
    assertIntegrationSeedAllowed(process.env.NODE_ENV);
    const input = parseIntegrationSeedInput(
      process.argv.slice(2),
      process.env,
    );
    const database = await import("../src/lib/prisma.js");
    client = database.prisma;
    const result = await seedIntegrationConnection(
      input,
      database.tenantTransaction,
    );
    console.log(`Integration connection ${result}.`);
  } catch (error) {
    const code = error instanceof IntegrationSeedError ? error.code : "";
    console.error(
      safeMessages[code] ??
        "Integration connection seeding failed; credential values were not printed.",
    );
    process.exitCode = 1;
  } finally {
    await client?.$disconnect();
  }
};

await main();
