"use client";

import React, { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Input, Select, Textarea } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/ToastProvider";
import { leadsApi, orgApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { isValidIndiaPhone } from "@/lib/cn";
import type { LeadRecord } from "@/lib/types";
import { CustomFieldInputs } from "@/features/custom-fields/CustomFieldInputs";
import { missingFields, savedValues, type CustomFieldAnswer, type FieldValues } from "@/features/custom-fields/types";
import { builtInValue, chosenOption, optionBody, optionChoices, useLeadOptions } from "./leadOptions";

interface LeadModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  lead?: LeadRecord | null;
}

// Backend LEAD_SOURCE_VALUES (packages/shared/src/leads.ts)
const LEAD_SOURCES = [
  { value: "MANUAL", label: "Manual" },
  { value: "WEBSITE", label: "Website" },
  { value: "ADS", label: "Ads" },
  { value: "WHATSAPP", label: "WhatsApp" },
  { value: "META_ADS", label: "Meta Ads" },
  { value: "REFERRAL", label: "Referral" },
  { value: "OTHER", label: "Other" },
];

// Backend LEAD_PURPOSE_VALUES (required on create)
const LEAD_PURPOSES = [
  { value: "COURSE_ENQUIRY", label: "Course Enquiry" },
  { value: "ADMISSION", label: "Admission" },
  { value: "FEES_PRICING", label: "Fees / Pricing" },
  { value: "DEMO_REQUEST", label: "Demo Request" },
  { value: "CALLBACK_REQUEST", label: "Callback Request" },
  { value: "OTHER", label: "Other" },
];

const LEAD_STATUSES = [
  { value: "NEW", label: "New" },
  { value: "CONTACTED", label: "Contacted" },
  { value: "QUALIFIED", label: "Qualified" },
  { value: "NOT_SURE", label: "Not Sure" },
  { value: "FOLLOW_UP", label: "Follow-up Scheduled" },
  { value: "CONVERTED", label: "Converted" },
  { value: "LOST", label: "Lost" },
];

export function LeadModal({ open, onClose, onSaved, lead }: LeadModalProps) {
  const toast = useToast();
  const isEdit = Boolean(lead);
  const lists = useLeadOptions(open);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [source, setSource] = useState("MANUAL");
  const [purpose, setPurpose] = useState("COURSE_ENQUIRY");
  const [purposeNote, setPurposeNote] = useState("");
  const [status, setStatus] = useState("NEW");
  const [lostReason, setLostReason] = useState("");
  const [course, setCourse] = useState("");
  const [stateId, setStateId] = useState("");
  const [states, setStates] = useState<Array<{ id: string; name: string }>>([]);
  const [campaign, setCampaign] = useState("");
  const [areaName, setAreaName] = useState("");
  const [pincode, setPincode] = useState("");
  const [phoneError, setPhoneError] = useState("");
  const [saving, setSaving] = useState(false);
  const [extra, setExtra] = useState<FieldValues>({});
  // The saved extra values of the lead. Lists do not have them, so they are loaded when the form opens.
  const [savedExtra, setSavedExtra] = useState<{ leadId: string; answers: CustomFieldAnswer[] } | "failed" | null>(null);

  const hasExtraFields = Boolean(lists?.customFields?.length);
  const leadId = lead?.id;
  useEffect(() => {
    setExtra({});
    setSavedExtra(null);
  }, [open, leadId]);
  useEffect(() => {
    if (!open || !leadId || !hasExtraFields) return;
    let isCurrent = true;
    leadsApi
      .get(leadId)
      .then((response) => {
        if (!isCurrent) return;
        const answers = unwrapData<LeadRecord>(response).customFields ?? [];
        setSavedExtra({ leadId, answers });
        setExtra(savedValues(answers));
      })
      .catch(() => { if (isCurrent) setSavedExtra("failed"); });
    return () => { isCurrent = false; };
  }, [open, leadId, hasExtraFields]);
  const isExtraLoaded = !isEdit || (savedExtra !== null && savedExtra !== "failed" && savedExtra.leadId === leadId);
  const extraFields = !hasExtraFields || !isExtraLoaded ? [] : isEdit && savedExtra && savedExtra !== "failed" ? savedExtra.answers : lists!.customFields!;
  const extraSaved = savedExtra && savedExtra !== "failed" ? savedValues(savedExtra.answers) : {};

  useEffect(() => {
    if (!open) return;
    setPhoneError("");
    orgApi
      .branchesRef()
      .then((r) => {
        const d = unwrapData<{ states?: Array<{ id: string; name: string }> }>(r);
        setStates(d?.states || []);
      })
      .catch(() => setStates([]));
    if (lead) {
      setName(lead.name || lead.fullName || "");
      setPhone(lead.phone || "");
      setEmail(lead.email || "");
      setSource(chosenOption(lead, "source") || "MANUAL");
      setPurpose(chosenOption(lead, "purpose") || "COURSE_ENQUIRY");
      setPurposeNote(lead.purposeNote || "");
      setStatus(chosenOption(lead, "status") || "NEW");
      setLostReason(lead.lostReason || "");
      setCourse(lead.course || "");
      setStateId(lead.stateId || "");
      setCampaign(lead.campaign || "");
      setAreaName(lead.areaName || "");
      setPincode(lead.pincode || "");
    } else {
      setName("");
      setPhone("");
      setEmail("");
      setSource("MANUAL");
      setPurpose("COURSE_ENQUIRY");
      setPurposeNote("");
      setStatus("NEW");
      setLostReason("");
      setCourse("");
      setStateId("");
      setCampaign("");
      setAreaName("");
      setPincode("");
    }
  }, [open, lead]);

  // An added option follows the rules of the built-in one it works like.
  const isLost = builtInValue("status", status, lists?.statuses, lead) === "LOST";
  const needsNote = builtInValue("purpose", purpose, lists?.purposes, lead) === "OTHER";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!name.trim()) {
      toast.error("Name is required");
      return;
    }
    if (!phone.trim() && !email.trim()) {
      setPhoneError("Provide a phone number or email.");
      toast.error("Phone or email is required");
      return;
    }
    if (phone.trim() && !isValidIndiaPhone(phone)) {
      setPhoneError("Enter a valid Indian phone (10 digits, 0XXXXXXXXXX, or +91XXXXXXXXXX).");
      toast.error("Invalid Indian phone number");
      return;
    }
    if (needsNote && !purposeNote.trim()) {
      toast.error("Purpose note is required when purpose is Other");
      return;
    }
    // The status is sent only when it or the lost reason changed. Marking as lost needs its own permission, and
    // someone who only corrects a phone number may not have it.
    const reasonChanged = isLost && lostReason.trim() !== (lead?.lostReason || "").trim();
    const statusChanged = isEdit && (status !== (chosenOption(lead, "status") || "NEW") || reasonChanged);
    if (statusChanged && isLost && !lostReason.trim()) {
      toast.error("Lost reason is required");
      return;
    }
    if (hasExtraFields && !isExtraLoaded) {
      toast.error("The additional details are not loaded", savedExtra === "failed" ? "Close the form and open it again." : "Wait a moment and save again.");
      return;
    }
    const missing = Object.values(missingFields(extraFields, extra))[0];
    if (missing) {
      toast.error(missing, "This field is required.");
      return;
    }
    // Sent only when changed, so an emptied field is cleared and one that has not loaded yet is left alone.
    const changedText = (field: "areaName" | "pincode", value: string) =>
      value.trim() === (lead?.[field] || "").trim() ? {} : { [field]: value.trim() || null };
    setPhoneError("");
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        ...(email.trim() ? { email: email.trim() } : {}),
        ...(source ? optionBody("source", source, lists?.sources, lead) : {}),
        ...optionBody("purpose", purpose, lists?.purposes, lead),
        ...(needsNote ? { purposeNote: purposeNote.trim() } : {}),
        ...(!isEdit ? { status: "NEW" } : statusChanged ? optionBody("status", status, lists?.statuses, lead) : {}),
        ...(statusChanged && isLost ? { lostReason: lostReason.trim() } : {}),
        ...(course.trim() ? { course: course.trim() } : {}),
        ...(stateId ? { stateId } : {}),
        ...(campaign.trim() ? { campaign: campaign.trim() } : {}),
        ...changedText("areaName", areaName),
        ...changedText("pincode", pincode),
        // Sent also without a change, because the server then checks the required ones.
        ...(hasExtraFields ? { customFields: Object.fromEntries(extraFields.map(({ id }) => [id, extra[id] ?? ""]).filter(([id, value]) => value !== (extraSaved[id!] ?? ""))) } : {}),
      };
      if (isEdit && lead) {
        await leadsApi.update(lead.id, payload);
        toast.success("Lead updated successfully");
      } else {
        await leadsApi.create(payload);
        toast.success("Lead added successfully", "New lead is now visible in your pipeline.");
      }
      onSaved();
      onClose();
    } catch (err) {
      toast.error(isEdit ? "Failed to update lead" : "Failed to create lead", err instanceof Error ? err.message : "Error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? "Edit Lead" : "Add New Lead"}
      subtitle={
        isEdit
          ? "Update lead details and pipeline status."
          : "Fill in the student inquiry details below."
      }
      size="lg"
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button loading={saving} onClick={handleSubmit}>
            {isEdit ? "Save Changes" : "Save Lead"}
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Full Name"
          required
          placeholder="e.g., Aarav Sharma"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Input
          label="Phone Number"
          placeholder="+91 98765 43210"
          hint="India 10-digit, 0-prefix, or +91 format"
          error={phoneError}
          value={phone}
          onChange={(e) => {
            setPhone(e.target.value);
            if (phoneError) setPhoneError("");
          }}
        />
        <Input
          label="Email Address"
          type="email"
          placeholder="aarav@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Select
          label="Lead Source"
          options={optionChoices(lists?.sources, LEAD_SOURCES, lead?.sourceOption ?? lead?.source)}
          value={source}
          onChange={(e) => setSource(e.target.value)}
        />
        <Select
          label="Purpose"
          required
          options={optionChoices(lists?.purposes, LEAD_PURPOSES, lead?.purposeOption ?? lead?.purpose)}
          value={purpose}
          onChange={(e) => setPurpose(e.target.value)}
        />
        {isEdit && (
          <Select
            label="Status"
            options={optionChoices(lists?.statuses, LEAD_STATUSES, lead?.statusOption ?? lead?.status)}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          />
        )}
        <Select
          label="State"
          placeholder="Select state"
          value={stateId}
          onChange={(e) => setStateId(e.target.value)}
          options={states.map((s) => ({ value: s.id, label: s.name }))}
        />
        <Input
          label="Course / Program"
          placeholder="e.g., MBBS, MBA"
          value={course}
          onChange={(e) => setCourse(e.target.value)}
        />
        <Input
          label="Campaign"
          placeholder="e.g., Winter Intake 2026"
          value={campaign}
          onChange={(e) => setCampaign(e.target.value)}
        />
        <Input
          label="Area / City"
          placeholder="e.g., Andheri West"
          value={areaName}
          onChange={(e) => setAreaName(e.target.value)}
        />
        <Input
          label="Pincode"
          placeholder="e.g., 400053"
          value={pincode}
          onChange={(e) => setPincode(e.target.value)}
        />
        {needsNote && (
          <div className="sm:col-span-2">
            <Textarea
              label="Purpose Note"
              required
              placeholder="Describe the enquiry purpose…"
              value={purposeNote}
              onChange={(e) => setPurposeNote(e.target.value)}
            />
          </div>
        )}
        {isEdit && isLost && (
          <div className="sm:col-span-2">
            <Textarea
              label="Lost Reason"
              required
              placeholder="Why was this lead lost?"
              value={lostReason}
              onChange={(e) => setLostReason(e.target.value)}
            />
          </div>
        )}
        {hasExtraFields && (
          <>
            <h3 className="border-t border-borderline pt-4 text-sm font-semibold text-ink sm:col-span-2">Additional Details</h3>
            {isExtraLoaded
              ? <CustomFieldInputs fields={extraFields} values={extra} saved={extraSaved} onChange={(id, value) => setExtra((current) => ({ ...current, [id]: value }))} />
              : <p className="text-sm text-ink-muted sm:col-span-2">{savedExtra === "failed" ? "They could not be loaded. Close the form and open it again." : "Loading…"}</p>}
          </>
        )}
      </form>
    </Modal>
  );
}
