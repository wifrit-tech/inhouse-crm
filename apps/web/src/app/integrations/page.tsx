"use client";

import React from "react";
import { Copy, Globe, MessageCircle, Share2, Webhook } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/ToastProvider";

const CHANNELS = [
  {
    name: "Meta Lead Ads",
    endpoint: "/api/webhooks/meta",
    auth: "x-hub-signature-256: sha256=<hex HMAC-SHA256> + hub.verify_token handshake",
    icon: <Share2 className="h-5 w-5 text-indigo-600" />,
    bg: "bg-indigo-50",
  },
  {
    name: "WhatsApp Business",
    endpoint: "/api/webhooks/whatsapp",
    auth: "x-hub-signature-256: sha256=<hex HMAC-SHA256> + hub.verify_token handshake",
    icon: <MessageCircle className="h-5 w-5 text-emerald-600" />,
    bg: "bg-emerald-50",
  },
  {
    name: "Google Lead Forms",
    endpoint: "/api/webhooks/google-leads",
    auth: "google_key timing-safe SHA-256 verification",
    icon: <Globe className="h-5 w-5 text-sky-600" />,
    bg: "bg-sky-50",
  },
  {
    name: "Website Lead Webhook",
    endpoint: "/api/webhooks/website-leads",
    auth: "X-Webhook-Key header verification",
    icon: <Webhook className="h-5 w-5 text-amber-600" />,
    bg: "bg-amber-50",
  },
];

export default function IntegrationsPage() {
  const toast = useToast();

  const copy = (path: string) => {
    const full = `${window.location.origin}${path}`;
    navigator.clipboard.writeText(full).then(() => {
      toast.success("Endpoint copied", full);
    });
  };

  return (
    <AppShell>
      <PageHeader
        title="Webhooks & Integrations"
        subtitle="Connect Meta, WhatsApp, Google Ads, and Website lead capture endpoints directly to your CRM."
      />

      <div className="grid gap-4 sm:grid-cols-2">
        {CHANNELS.map((ch) => (
          <Card key={ch.endpoint} className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${ch.bg}`}>
                  {ch.icon}
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-ink">{ch.name}</h3>
                  <p className="text-xs text-ink-secondary">CSRF-exempt external POST</p>
                </div>
              </div>
              <Badge tone="emerald">Ready</Badge>
            </div>
            <div className="rounded-lg border border-borderline bg-slate-50 p-2.5 font-mono text-xs text-ink">
              {ch.endpoint}
            </div>
            <p className="text-xs text-ink-muted">{ch.auth}</p>
            <Button
              size="sm"
              variant="secondary"
              icon={<Copy className="h-3.5 w-3.5" />}
              onClick={() => copy(ch.endpoint)}
            >
              Copy Webhook URL
            </Button>
          </Card>
        ))}
      </div>
    </AppShell>
  );
}
