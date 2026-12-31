"use client";

import { useCallback, useEffect, useState } from "react";
import { UserPlus } from "lucide-react";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Input, Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { youTubersApi } from "@/lib/api";
import { unwrapData, unwrapList } from "@/lib/api-client";
import { formatDate } from "@/lib/cn";
import type { YouTuberRecord } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

const EMPTY = { name: "", email: "", phone: "", stateId: "" };
const PAGE_SIZE = 20;
const errorText = (error: unknown) => (error instanceof Error ? error.message : "Please try again.");

export function YouTubersTab({ onCount }: { onCount: (count: number) => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<YouTuberRecord[]>([]);
  const [states, setStates] = useState<Array<{ id: string; name: string }>>([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    try {
      const { items, meta } = unwrapList<YouTuberRecord>(
        await youTubersApi.list({ page, limit: PAGE_SIZE, search: search.trim() || undefined }),
      );
      if (!run.isCurrent()) return;
      setRows(items);
      setTotalPages(Math.max(1, Number(meta?.totalPages ?? 1)));
      if (!search.trim()) onCount(Number(meta?.total ?? items.length));
    } catch (error) {
      if (run.kind === "background" || !run.isCurrent()) return;
      toast.error("Could not load YouTubers", errorText(error));
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [onCount, page, search, toast]);
  const reload = useLiveData(load);

  useEffect(() => {
    if (!open || states.length) return;
    youTubersApi
      .states()
      .then((res) => setStates(unwrapData<Array<{ id: string; name: string }>>(res) ?? []))
      .catch((error) => toast.error("Could not load states", errorText(error)));
  }, [open, states.length, toast]);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.stateId) {
      toast.error("Choose a state");
      return;
    }
    setSaving(true);
    try {
      await youTubersApi.create(form);
      toast.success("YouTuber created", "A link to create a password was sent to their email.");
      setOpen(false);
      setForm(EMPTY);
      await reload();
    } catch (error) {
      toast.error("Could not create YouTuber", errorText(error));
    } finally {
      setSaving(false);
    }
  };

  const act = async (row: YouTuberRecord, action: () => Promise<unknown>, done: string) => {
    setBusyId(row.id);
    try {
      await action();
      toast.success(done);
      await reload();
    } catch (error) {
      toast.error("Could not update YouTuber", errorText(error));
    } finally {
      setBusyId("");
    }
  };

  const columns: Column<YouTuberRecord>[] = [
    {
      key: "name",
      header: "YouTuber",
      render: (r) => (
        <div>
          <p className="font-medium text-ink">{r.name}</p>
          <p className="text-xs text-ink-muted">{r.email || "—"}</p>
        </div>
      ),
    },
    { key: "phone", header: "Phone", render: (r) => r.phone || "—" },
    { key: "state", header: "State", render: (r) => r.state || "—" },
    { key: "leads", header: "Leads", render: (r) => <span className="tabular-nums">{r.leadCount}</span> },
    { key: "status", header: "Status", render: (r) => (r.status === "NO_LOGIN" ? <Badge>No login</Badge> : <StatusBadge status={r.status} />) },
    { key: "created", header: "Created", render: (r) => formatDate(r.createdAt) },
    {
      key: "actions",
      header: "Action",
      render: (r) =>
        r.status === "NO_LOGIN" ? (
          <span className="text-xs text-ink-muted">—</span>
        ) : (
          <div className="flex gap-2">
            {r.status === "INVITED" && (
              <Button size="sm" variant="soft" disabled={busyId === r.id} onClick={() => act(r, () => youTubersApi.resendInvite(r.id), "Invitation sent again")}>
                Resend Invite
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              disabled={busyId === r.id}
              onClick={() => act(r, () => youTubersApi.setActive(r.id, r.status === "DISABLED"), r.status === "DISABLED" ? "YouTuber activated" : "YouTuber deactivated")}
            >
              {r.status === "DISABLED" ? "Activate" : "Deactivate"}
            </Button>
          </div>
        ),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-full sm:max-w-xs">
          <Input
            aria-label="Search YouTubers"
            placeholder="Search name, email, phone…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <Button icon={<UserPlus className="h-4 w-4" />} onClick={() => setOpen(true)}>Add YouTuber</Button>
      </div>

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        loading={loading}
        emptyTitle="No YouTubers found"
        emptyDescription="Add a YouTuber to send them a login."
      />

      {totalPages > 1 && (
        <nav aria-label="YouTuber pagination" className="flex items-center justify-end gap-2">
          <Button variant="secondary" size="sm" disabled={loading || page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span className="text-xs text-ink-secondary">Page {page} of {totalPages}</span>
          <Button variant="secondary" size="sm" disabled={loading || page >= totalPages} onClick={() => setPage(page + 1)}>Next</Button>
        </nav>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Add YouTuber"
        subtitle="They get an email with a link to create their password."
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={saving} onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" form="youtuber-form" loading={saving}>Create &amp; Send Invite</Button>
          </>
        }
      >
        <form id="youtuber-form" onSubmit={create} className="space-y-3">
          <Input label="Name" required minLength={2} maxLength={160} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input label="Email" type="email" required maxLength={254} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <Input label="Phone Number" type="tel" required maxLength={20} placeholder="10-digit mobile number" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <Select
            label="State"
            required
            placeholder="Select state"
            value={form.stateId}
            onChange={(e) => setForm({ ...form, stateId: e.target.value })}
            options={states.map((s) => ({ value: s.id, label: s.name }))}
          />
        </form>
      </Modal>
    </div>
  );
}
