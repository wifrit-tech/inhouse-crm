"use client";

import React, { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Input, Select } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/ToastProvider";
import { agentsApi } from "@/lib/api";
import type { AgentRecord } from "@/lib/types";

interface AgentModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  agent?: AgentRecord | null;
  countries: Array<{ id: string; name: string }>;
  colleges: Array<{ id: string; name: string }>;
}

export function AgentModal({
  open,
  onClose,
  onSaved,
  agent,
  countries,
  colleges,
}: AgentModalProps) {
  const toast = useToast();
  const isEdit = Boolean(agent);
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [handledBy, setHandledBy] = useState("");
  const [countryId, setCountryId] = useState("");
  const [collegeId, setCollegeId] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(agent?.name || "");
    setCompany(agent?.company || "");
    setHandledBy(agent?.handledBy || "");
    setCountryId(agent?.countryId || agent?.country?.id || "");
    setCollegeId(agent?.collegeId || agent?.college?.id || "");
  }, [open, agent]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !company.trim() || !handledBy.trim()) {
      toast.error("Name, company, and handled-by are required");
      return;
    }
    setSaving(true);
    try {
      const body = {
        name: name.trim(),
        company: company.trim(),
        handledBy: handledBy.trim(),
        countryId: countryId || null,
        collegeId: collegeId || null,
      };
      if (isEdit && agent) {
        await agentsApi.update(agent.id, body);
        toast.success("Agent updated successfully");
      } else {
        await agentsApi.create(body);
        toast.success("Agent created successfully");
      }
      onSaved();
      onClose();
    } catch (err) {
      toast.error("Could not save agent", err instanceof Error ? err.message : "Error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? "Edit Agent" : "Add New Agent"}
      subtitle="Partner agencies referring students to your admissions team."
      size="md"
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button loading={saving} onClick={handleSubmit}>
            {isEdit ? "Save Changes" : "Create Agent"}
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
        <Input label="Agent Name" required maxLength={160} value={name} onChange={(e) => setName(e.target.value)} />
        <Input label="Company" required maxLength={200} value={company} onChange={(e) => setCompany(e.target.value)} />
        <Input label="Handled By" required maxLength={160} value={handledBy} onChange={(e) => setHandledBy(e.target.value)} />
        <Select
          label="Country (Optional)"
          placeholder="Any country"
          value={countryId}
          onChange={(e) => setCountryId(e.target.value)}
          options={countries.map((c) => ({ value: c.id, label: c.name }))}
        />
        <div className="sm:col-span-2">
          <Select
            label="Preferred College (Optional)"
            placeholder="Any college"
            value={collegeId}
            onChange={(e) => setCollegeId(e.target.value)}
            options={colleges.map((c) => ({ value: c.id, label: c.name }))}
          />
        </div>
      </form>
    </Modal>
  );
}
