import { createHmac, timingSafeEqual } from "node:crypto";
import express, { Router, type RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { LeadApiError } from "../leads/http.js";
import { ingestExternalLead } from "./ingestion.js";
import { mockExternalLeadSchema } from "./schemas.js";
import {
  metaLeadgenChangeSchema,
  metaWebhookEnvelopeSchema,
  persistMetaWebhookEvent,
  preserveMetaNumericIds,
  verifyMetaHandshakeToken,
  verifyMetaWebhookSignature,
} from "./meta-webhook.js";
import { createGoogleLeadWebhookHandler } from "./google-leads.js";
import { createWebsiteLeadWebhookHandler } from "./website-leads.js";
import {
  createWhatsAppHandshakeHandler,
  createWhatsAppWebhookHandler,
} from "./whatsapp-webhook.js";
import {
  createRazorpayWebhookHandler,
  type RazorpayWebhookOptions,
} from "../payments/razorpay-webhook.js";

type MockTokenClaims = {
  organizationId: string;
  connectionId: string;
  expiresAt: number;
};

type RouterOptions = {
  environment?: string;
  mockSecret?: string;
  ingest?: typeof ingestExternalLead;
  metaVerifyToken?: string;
  metaAppSecret?: string;
  persistMetaEvent?: typeof persistMetaWebhookEvent;
  logMetaCode?: (code: string) => void;
  googleLead?: Parameters<typeof createGoogleLeadWebhookHandler>[0];
  websiteLead?: Parameters<typeof createWebsiteLeadWebhookHandler>[0];
  whatsappVerifyToken?: string;
  whatsappAppSecret?: string;
  whatsappLead?: Parameters<typeof createWhatsAppWebhookHandler>[1];
  razorpayWebhookSecret?: string;
  razorpay?: RazorpayWebhookOptions;
};

export const isMockWebhookCsrfExempt = (method: string, path: string) =>
  method === "POST" && path === "/api/webhooks/mock/lead";

export const isIntegrationWebhookCsrfExempt = (
  method: string,
  path: string,
) =>
  isMockWebhookCsrfExempt(method, path) ||
  (method === "POST" && path === "/api/webhooks/meta") ||
  (method === "POST" && path === "/api/webhooks/google-leads") ||
  (method === "POST" && path === "/api/webhooks/whatsapp") ||
  (method === "POST" && path === "/api/webhooks/razorpay") ||
  (method === "POST" && path === "/api/webhooks/website-leads");

const secretIsUsable = (secret: string | undefined) =>
  Boolean(secret && Buffer.byteLength(secret, "utf8") >= 32);

export const createIntegrationMockToken = (
  claims: MockTokenClaims,
  secret: string,
) => {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
};

const verifyMockToken = (
  token: string | undefined,
  secret: string,
  connectionId: string,
): MockTokenClaims | null => {
  if (!token) return null;
  const [payload, suppliedSignature, extra] = token.split(".");
  if (!payload || !suppliedSignature || extra !== undefined) return null;
  const expectedSignature = createHmac("sha256", secret)
    .update(payload)
    .digest();
  let actualSignature: Buffer;
  try {
    actualSignature = Buffer.from(suppliedSignature, "base64url");
  } catch {
    return null;
  }
  if (
    actualSignature.length !== expectedSignature.length ||
    !timingSafeEqual(actualSignature, expectedSignature)
  )
    return null;
  try {
    const claims = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as Partial<MockTokenClaims>;
    if (
      typeof claims.organizationId !== "string" ||
      !claims.organizationId ||
      claims.connectionId !== connectionId ||
      typeof claims.expiresAt !== "number" ||
      claims.expiresAt <= Date.now()
    )
      return null;
    return claims as MockTokenClaims;
  } catch {
    return null;
  }
};

const asyncRoute = (handler: RequestHandler): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };

export const createMetaHandshakeHandler = (
  verifyToken: string | undefined,
): RequestHandler => (req, res) => {
  const mode = req.query["hub.mode"];
  const suppliedToken = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (
    mode === "subscribe" &&
    typeof challenge === "string" &&
    verifyMetaHandshakeToken(
      typeof suppliedToken === "string" ? suppliedToken : undefined,
      verifyToken,
    )
  ) {
    res.type("text/plain").status(200).send(challenge);
    return;
  }
  res.sendStatus(403);
};

export const createMetaWebhookHandler = (options: {
  appSecret?: string;
  persistEvent?: typeof persistMetaWebhookEvent;
  logCode?: (code: string) => void;
} = {}): RequestHandler =>
  asyncRoute(async (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (
      !verifyMetaWebhookSignature(
        rawBody,
        req.get("x-hub-signature-256"),
        options.appSecret,
      )
    ) {
      res.sendStatus(401);
      return;
    }

    let body: unknown;
    try {
      body = JSON.parse(preserveMetaNumericIds(rawBody.toString("utf8")));
    } catch {
      res.sendStatus(400);
      return;
    }
    const parsed = metaWebhookEnvelopeSchema.safeParse(body);
    if (!parsed.success) {
      res.sendStatus(400);
      return;
    }
    if (parsed.data.object !== "page") {
      res.status(200).type("text/plain").send("EVENT_RECEIVED");
      return;
    }

    for (const entry of parsed.data.entry ?? []) {
      for (const change of entry.changes ?? []) {
        if (change.field !== "leadgen") continue;
        const leadgen = metaLeadgenChangeSchema.safeParse(change.value);
        if (!leadgen.success) continue;
        try {
          const persistEvent = options.persistEvent ?? persistMetaWebhookEvent;
          const persisted = await persistEvent(
            leadgen.data.page_id,
            leadgen.data.leadgen_id,
          );
          if (persisted.status === "UNKNOWN_OR_INACTIVE")
            (options.logCode ?? ((code: string) => console.error(code)))(
              "META_CONNECTION_UNKNOWN_OR_INACTIVE",
            );
        } catch {
          (options.logCode ?? ((code: string) => console.error(code)))(
            "META_WEBHOOK_PERSIST_FAILED",
          );
          res.sendStatus(503);
          return;
        }
      }
    }
    res.status(200).type("text/plain").send("EVENT_RECEIVED");
  });

export const createIntegrationWebhookRouter = (
  options: RouterOptions = {},
) => {
  const router = Router();
  const environment = options.environment ?? process.env.NODE_ENV;
  const metaVerifyToken = options.metaVerifyToken ?? process.env.META_VERIFY_TOKEN;
  const metaAppSecret = options.metaAppSecret ?? process.env.META_APP_SECRET;
  const whatsappVerifyToken = options.whatsappVerifyToken ?? process.env.WHATSAPP_VERIFY_TOKEN;
  const whatsappAppSecret = options.whatsappAppSecret ?? process.env.WHATSAPP_APP_SECRET;
  const persistEvent = options.persistMetaEvent ?? persistMetaWebhookEvent;
  const logMetaCode = options.logMetaCode ?? ((code: string) => console.error(code));

  router.get("/meta", createMetaHandshakeHandler(metaVerifyToken));

  router.post(
    "/meta",
    rateLimit({
      windowMs: 60_000,
      limit: 300,
      standardHeaders: true,
      legacyHeaders: false,
    }),
    express.raw({ type: "*/*", limit: "1mb" }),
    createMetaWebhookHandler({
      appSecret: metaAppSecret,
      persistEvent,
      logCode: logMetaCode,
    }),
  );

  router.get("/whatsapp", createWhatsAppHandshakeHandler(whatsappVerifyToken));

  router.post(
    "/whatsapp",
    rateLimit({
      windowMs: 60_000,
      limit: 300,
      standardHeaders: true,
      legacyHeaders: false,
    }),
    express.raw({ type: "*/*", limit: "1mb" }),
    createWhatsAppWebhookHandler(whatsappAppSecret, options.whatsappLead),
  );

  router.post(
    "/razorpay",
    rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: true, legacyHeaders: false }),
    express.raw({ type: "*/*", limit: "1mb" }),
    createRazorpayWebhookHandler(options.razorpayWebhookSecret ?? process.env.RAZORPAY_WEBHOOK_SECRET, options.razorpay),
  );

  const googleJsonParser = express.json({ limit: "32kb", strict: true });
  const parseGoogleJson: RequestHandler = (req, res, next) => {
    googleJsonParser(req, res, (error?: unknown) => {
      if (!error) {
        next();
        return;
      }
      const tooLarge =
        typeof error === "object" &&
        error !== null &&
        "type" in error &&
        error.type === "entity.too.large";
      res.status(tooLarge ? 413 : 400).json({ success: false });
    });
  };

  router.post(
    "/google-leads",
    rateLimit({
      windowMs: 60_000,
      limit: 300,
      standardHeaders: true,
      legacyHeaders: false,
    }),
    parseGoogleJson,
    createGoogleLeadWebhookHandler(options.googleLead),
  );

  router.post(
    "/website-leads",
    rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: true, legacyHeaders: false }),
    parseGoogleJson,
    createWebsiteLeadWebhookHandler(options.websiteLead),
  );

  const secret = options.mockSecret ?? process.env.INTEGRATION_MOCK_SECRET;
  if (environment !== "production" && secretIsUsable(secret)) {
    const ingest = options.ingest ?? ingestExternalLead;
    router.post(
      "/mock/lead",
      rateLimit({
        windowMs: 60_000,
        limit: 20,
        standardHeaders: true,
        legacyHeaders: false,
      }),
      asyncRoute(async (req, res) => {
      const parsed = mockExternalLeadSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          message: "Validation failed",
          code: "VALIDATION_ERROR",
          errors: parsed.error.issues.map((issue) => ({
            field: issue.path.map(String).join(".") || "request",
            message: issue.message,
          })),
        });
        return;
      }
      const claims = verifyMockToken(
        req.get("x-integration-mock-token"),
        secret!,
        parsed.data.connectionId,
      );
      if (!claims) {
        res.status(401).json({
          success: false,
          message: "Valid mock authorization is required",
          code: "UNAUTHORIZED",
        });
        return;
      }
      try {
        const { connectionId, ...normalized } = parsed.data;
        const data = await ingest(
          { id: connectionId, organizationId: claims.organizationId },
          normalized,
        );
        res.status(200).json({
          success: true,
          message: "External lead ingestion completed",
          data,
        });
      } catch (error) {
        if (error instanceof LeadApiError) {
          res.status(error.status).json({
            success: false,
            message: error.message,
            code: error.code,
          });
          return;
        }
        throw error;
      }
      }),
    );
  }
  return router;
};

export const integrationWebhookRouter = createIntegrationWebhookRouter();
