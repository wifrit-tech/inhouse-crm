import "dotenv/config";
import { randomUUID } from "node:crypto";

const API_URL = "http://localhost:4000/api/webhooks/google-leads";

export const assertGoogleLeadSimulationAllowed = (environment: string | undefined) => {
  if (environment === "production")
    throw new Error("GOOGLE_LEAD_SIMULATION_DISABLED_IN_PRODUCTION");
};

export const buildGoogleLeadSimulationPayload = (
  formId: string,
  googleKey: string,
  leadId = `sim-${randomUUID()}`,
) => ({
  lead_id: leadId,
  form_id: formId,
  campaign_id: "local-simulator",
  google_key: googleKey,
  is_test: true,
  user_column_data: [
    { column_id: "FULL_NAME", string_value: "Google Simulator Lead" },
    { column_id: "EMAIL", string_value: "google-simulator@example.test" },
    {
      column_id: "PHONE_NUMBER",
      string_value: `+919${leadId.replace(/\D/g, "").slice(-9).padStart(9, "0")}`,
    },
    { column_id: "COURSE", column_name: "Course", string_value: "Simulator Course" },
  ],
});

const main = async () => {
  try {
    assertGoogleLeadSimulationAllowed(process.env.NODE_ENV);
    const formId = process.env.GOOGLE_LEADS_FORM_ID;
    const googleKey = process.env.GOOGLE_LEADS_KEY;
    if (!formId || !googleKey) throw new Error("GOOGLE_SIMULATOR_CONFIG_MISSING");

    const response = await fetch(API_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(buildGoogleLeadSimulationPayload(formId, googleKey)),
    });
    if (!response.ok) throw new Error(`GOOGLE_WEBHOOK_HTTP_${response.status}`);
    console.log("Google lead simulation completed.");
  } catch (error) {
    const code = error instanceof Error ? error.message : "GOOGLE_LEAD_SIMULATION_FAILED";
    const safeCodes = new Set([
      "GOOGLE_LEAD_SIMULATION_DISABLED_IN_PRODUCTION",
      "GOOGLE_SIMULATOR_CONFIG_MISSING",
    ]);
    console.error(safeCodes.has(code) || /^GOOGLE_WEBHOOK_HTTP_\d{3}$/.test(code)
      ? code
      : "GOOGLE_LEAD_SIMULATION_FAILED");
    process.exitCode = 1;
  }
};

if (process.argv[1]?.replaceAll("\\", "/").endsWith("/simulate-google-lead.ts"))
  await main();
