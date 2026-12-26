"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Building2, LogOut, Plus } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { useToast } from "@/components/ui/ToastProvider";
import { platformApi } from "@/lib/api";
import { unwrapList } from "@/lib/api-client";
import type { PlatformOrg, WorkspaceType } from "@/lib/types";

export default function PlatformAdminPage() {
  const toast = useToast();
  const [authed, setAuthed] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [orgs, setOrgs] = useState<PlatformOrg[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [adminName, setAdminName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [workspaceType, setWorkspaceType] = useState<WorkspaceType>("SAAS");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await platformApi.listOrganizations();
      setOrgs(unwrapList<PlatformOrg>(res).items);
      setAuthed(true);
    } catch {
      setAuthed(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSigningIn(true);
    try {
      await platformApi.login({ email, password });
      toast.success("Platform admin signed in");
      load();
    } catch (err) {
      toast.error("Login failed", err instanceof Error ? err.message : "Invalid credentials");
    } finally {
      setSigningIn(false);
    }
  };

  const handleCreate = async () => {
    setCreating(true);
    try {
      await platformApi.createOrganization({ name: name.trim(), slug: slug.trim().toLowerCase(), adminName: adminName.trim(), adminEmail: adminEmail.trim(), workspaceType });
      toast.success("Organization provisioned");
      setCreateOpen(false);
      setName(""); setSlug(""); setAdminName(""); setAdminEmail("");
      load();
    } catch (err) {
      toast.error("Creation failed", err instanceof Error ? err.message : "Error");
    } finally {
      setCreating(false);
    }
  };

  const columns: Column<PlatformOrg>[] = [
    {
      key: "name",
      header: "Organization",
      render: (r) => (
        <div>
          <p className="font-medium text-ink">{r.name}</p>
          <p className="font-mono text-xs text-ink-muted">{r.slug}</p>
        </div>
      ),
    },
    { key: "workspace", header: "Workspace", render: (r) => <Badge tone={r.workspaceType === "INTERNAL" ? "indigo" : "sky"}>{r.workspaceType}</Badge> },
    { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
    {
      key: "actions",
      header: "Controls",
      render: (r) => (
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              try {
                const next: WorkspaceType = r.workspaceType === "INTERNAL" ? "SAAS" : "INTERNAL";
                await platformApi.updateWorkspaceType(r.id, next);
                toast.success(`Switched to ${next}`);
                load();
              } catch (err) {
                toast.error("Failed", err instanceof Error ? err.message : "Error");
              }
            }}
          >
            Toggle Type
          </Button>
          <Button
            size="sm"
            variant={r.status === "ACTIVE" ? "danger" : "soft"}
            onClick={async () => {
              try {
                const next = r.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
                await platformApi.updateStatus(r.id, next);
                toast.success(`Organization ${next.toLowerCase()}`);
                load();
              } catch (err) {
                toast.error("Failed", err instanceof Error ? err.message : "Error");
              }
            }}
          >
            {r.status === "ACTIVE" ? "Suspend" : "Activate"}
          </Button>
        </div>
      ),
    },
  ];

  if (!authed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
        <Card className="w-full max-w-md p-7 shadow-floating">
          <div className="mb-5 flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-white">
              <Building2 className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-ink">Platform Admin</h1>
              <p className="text-xs text-ink-secondary">Separate super-admin cookie session</p>
            </div>
          </div>
          <form onSubmit={handleLogin} className="space-y-4">
            <Input label="Admin Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            <Input label="Password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            <Button type="submit" loading={signingIn} className="w-full" size="lg">Sign In</Button>
          </form>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto min-h-screen max-w-6xl p-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink">Platform Organizations</h1>
          <p className="text-sm text-ink-secondary">Provision tenants, switch SAAS/INTERNAL workspace types, and manage status.</p>
        </div>
        <div className="flex gap-2">
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreateOpen(true)}>
            Create Organization
          </Button>
          <Button
            variant="secondary"
            icon={<LogOut className="h-4 w-4" />}
            onClick={async () => {
              await platformApi.logout();
              setAuthed(false);
            }}
          >
            Sign Out
          </Button>
        </div>
      </div>

      <DataTable columns={columns} rows={orgs} rowKey={(r) => r.id} loading={loading} />

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Provision Organization"
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button loading={creating} onClick={handleCreate}>Create Organization</Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Organization Name" required value={name} onChange={(e) => setName(e.target.value)} />
          <Input label="Slug (lowercase)" required placeholder="acme-edu" value={slug} onChange={(e) => setSlug(e.target.value)} />
          <Input label="Admin Name" required value={adminName} onChange={(e) => setAdminName(e.target.value)} />
          <Input label="Admin Email" type="email" required value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} />
          <div className="sm:col-span-2">
            <Select
              label="Workspace Type"
              value={workspaceType}
              onChange={(e) => setWorkspaceType(e.target.value as WorkspaceType)}
              options={[
                { value: "SAAS", label: "SAAS (CRM & LMS)" },
                { value: "INTERNAL", label: "INTERNAL (Full Study-Abroad)" },
              ]}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
