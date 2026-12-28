"use client";

import React, { useCallback, useState } from "react";
import Link from "next/link";
import { Edit2, Handshake, Plus, Power, Search, Users } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { useToast } from "@/components/ui/ToastProvider";
import { agentsApi } from "@/lib/api";
import { unwrapData, unwrapList } from "@/lib/api-client";
import { AgentModal } from "@/features/agents/AgentModal";
import type { AgentRecord } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

export default function AgentsPage() {
  const toast = useToast();
  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [search, setSearch] = useState("");
  const [countries, setCountries] = useState<Array<{ id: string; name: string }>>([]);
  const [colleges, setColleges] = useState<Array<{ id: string; name: string }>>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AgentRecord | null>(null);

  const load = useCallback(async (run: LiveRun) => {
    try {
      const [aRes, refRes] = await Promise.all([
        agentsApi.list({ search: search.trim() || undefined, page: 1, pageSize: 50 }),
        run.kind === "background" ? null : agentsApi.referenceData().catch(() => null),
      ]);
      if (!run.isCurrent()) return;
      setAgents(unwrapList<AgentRecord>(aRes).items);
      if (refRes) {
        const ref = unwrapData<{
          countries?: Array<{ id: string; name: string }>;
          colleges?: Array<{ id: string; name: string }>;
        }>(refRes);
        setCountries(ref?.countries || []);
        setColleges(ref?.colleges || []);
      }
    } catch (err) {
      if (run.kind === "background" || !run.isCurrent()) return;
      toast.error("Failed to load agents", err instanceof Error ? err.message : "Error");
    }
  }, [search, toast]);

  const reload = useLiveData(load);

  const toggleStatus = async (agent: AgentRecord) => {
    try {
      await agentsApi.setStatus(agent.id, !agent.isActive);
      toast.success(agent.isActive ? "Agent deactivated" : "Agent activated");
      void reload();
    } catch (err) {
      toast.error("Status update failed", err instanceof Error ? err.message : "Error");
    }
  };

  return (
    <AppShell>
      <PageHeader
        title="Agents Directory"
        subtitle="Manage partner agencies, country/college focus, and referred students."
        actions={
          <>
            <Link href="/agents/students">
              <Button variant="secondary" icon={<Users className="h-4 w-4" />}>
                Agent Students
              </Button>
            </Link>
            <Button
              icon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setEditing(null);
                setModalOpen(true);
              }}
            >
              Add Agent
            </Button>
          </>
        }
      />

      <div className="mb-4 rounded-card border border-borderline bg-white p-3 shadow-card">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" />
          <input
            type="text"
            placeholder="Search agents…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 w-full rounded-lg border border-borderline bg-slate-50/70 pl-9 pr-3 text-sm focus:border-brand focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {agents.map((a) => (
          <Card key={a.id} className="flex flex-col justify-between p-5">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-soft text-brand">
                    <Handshake className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-ink">{a.name}</h3>
                    <p className="text-xs text-ink-secondary">{a.company}</p>
                  </div>
                </div>
                <Badge tone={a.isActive === false ? "rose" : "emerald"}>
                  {a.isActive === false ? "Inactive" : "Active"}
                </Badge>
              </div>

              <div className="mt-4 space-y-1.5 text-xs text-ink-secondary">
                <p>Handled by: <span className="font-medium text-ink">{a.handledBy}</span></p>
                <p>Students: <span className="font-medium text-ink">{a._count?.students ?? a.studentCount ?? 0}</span></p>
                {a.country?.name && <p>Country: <span className="font-medium text-ink">{a.country.name}</span></p>}
                {a.college?.name && <p>College: <span className="font-medium text-ink">{a.college.name}</span></p>}
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2 border-t border-borderline pt-3">
              <Button
                size="sm"
                variant="secondary"
                icon={<Edit2 className="h-3.5 w-3.5" />}
                onClick={() => {
                  setEditing(a);
                  setModalOpen(true);
                }}
              >
                Edit
              </Button>
              <Button
                size="sm"
                variant={a.isActive === false ? "soft" : "danger"}
                icon={<Power className="h-3.5 w-3.5" />}
                onClick={() => toggleStatus(a)}
              >
                {a.isActive === false ? "Activate" : "Deactivate"}
              </Button>
            </div>
          </Card>
        ))}
        {agents.length === 0 && (
          <Card className="col-span-full p-10 text-center text-sm text-ink-muted">
            No agents found. Click &ldquo;Add Agent&rdquo; to register your first partner.
          </Card>
        )}
      </div>

      <AgentModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSaved={reload}
        agent={editing}
        countries={countries}
        colleges={colleges}
      />
    </AppShell>
  );
}
