"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { studentsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import type { StudentPortalData } from "@/lib/types";

type FormValues = { firstName: string; middleName: string; lastName: string; phone: string; gender: string; dob: string; fatherName: string; motherName: string; address: string; district: string; pinCode: string; stateId: string; hsPassYear: string; hsMarks: string; neetScore: string; collegeIds: string[]; declarationAccepted: boolean };
const empty: FormValues = { firstName: "", middleName: "", lastName: "", phone: "", gender: "", dob: "", fatherName: "", motherName: "", address: "", district: "", pinCode: "", stateId: "", hsPassYear: "", hsMarks: "", neetScore: "", collegeIds: ["", ""], declarationAccepted: false };
type PortalFormData = StudentPortalData & { states?: Array<{ id: string; name: string }>; countries?: Array<{ id: string; name: string }> };

export default function FormUpdatePage() {
  const [portal, setPortal] = useState<PortalFormData | null>(null);
  const [values, setValues] = useState<FormValues>(empty);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const router = useRouter();
  useEffect(() => {
    studentsApi.portalMe().then((response) => {
      const data = unwrapData<PortalFormData>(response); setPortal(data);
      const profile = data.profile;
      setValues({ ...empty, firstName: profile?.firstName || "", middleName: profile?.middleName || "", lastName: profile?.lastName || "", phone: profile?.phone || "", gender: profile?.gender || "", dob: profile?.dob?.slice(0, 10) || "", fatherName: profile?.fatherName || "", motherName: profile?.motherName || "", address: profile?.address || "", district: profile?.district || "", pinCode: profile?.pinCode || "", stateId: typeof profile?.state === "object" ? profile.state?.id || "" : "", hsPassYear: profile?.hsPassYear ? String(profile.hsPassYear) : "", hsMarks: profile?.hsMarks != null ? String(profile.hsMarks) : "", neetScore: profile?.neetScore != null ? String(profile.neetScore) : "", collegeIds: [data.preferences?.[0]?.college?.id || "", data.preferences?.[1]?.college?.id || ""] });
    }).catch(() => toast.error("Could not load your registration form"));
  }, []);
  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => setValues((prev) => ({ ...prev, [key]: value }));
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!values.declarationAccepted) { toast.error("Please accept the declaration before saving"); return; }
    const collegeIds = values.collegeIds.filter(Boolean);
    if (!collegeIds.length || new Set(collegeIds).size !== collegeIds.length) { toast.error("Choose at least one and up to two different college preferences"); return; }
    const countries = collegeIds.map((id) => portal?.colleges?.find((college) => college.id === id)?.countryId || portal?.countries?.find((country) => country.name.toLowerCase() === portal.colleges?.find((college) => college.id === id)?.country?.toLowerCase())?.id || "");
    if (countries.some((id) => !id)) { toast.error("A selected college is missing country information"); return; }
    setBusy(true);
    try {
      await studentsApi.updateProfile({ ...values, fatherMobile: portal?.profile?.fatherMobile || null, motherMobile: portal?.profile?.motherMobile || null, collegeIds, countryIds: countries, hsPassYear: values.hsPassYear || null, hsMarks: values.hsMarks || null, neetScore: values.neetScore || null, declarationAccepted: true });
      toast.success("Registration details saved"); router.push("/student-portal#payment");
    } catch (error) { toast.error("Could not save changes", error instanceof Error ? error.message : "Please check the fields and try again."); }
    finally { setBusy(false); }
  };

  const collegeOptions = (index: number) => (portal?.colleges || []).filter((college) => college.id !== values.collegeIds[1 - index]).map((college) => ({ value: college.id, label: [college.name, college.country].filter(Boolean).join(" · ") }));
  return <div className="space-y-5">
    <div><h2 className="text-2xl font-semibold text-ink">Form Update</h2><p className="mt-1 text-sm text-ink-secondary">Review and update your student registration details.</p></div>
    <form onSubmit={save}><Card className="space-y-6 p-5 sm:p-6">
      <section><h3 className="mb-3 text-sm font-semibold text-ink">Personal Details</h3><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><Input label="First Name" required value={values.firstName} onChange={(e) => set("firstName", e.target.value)} /><Input label="Middle Name" value={values.middleName} onChange={(e) => set("middleName", e.target.value)} /><Input label="Last Name" required value={values.lastName} onChange={(e) => set("lastName", e.target.value)} /><Input label="Mobile No" required type="tel" maxLength={40} value={values.phone} onChange={(e) => set("phone", e.target.value)} /><Select label="Gender" required value={values.gender} onChange={(e) => set("gender", e.target.value)} placeholder="Select gender" options={[...new Set([values.gender, "Male", "Female", "Other"].filter(Boolean))].map((value) => ({ value, label: value }))} /><Input label="Date of Birth" required type="date" value={values.dob} onChange={(e) => set("dob", e.target.value)} /><Input label="Email" type="email" readOnly value={portal?.profile?.email || "Not available"} hint="Your email is your login ID and cannot be changed here." /></div></section>
      <section><h3 className="mb-3 text-sm font-semibold text-ink">Family Details</h3><div className="grid gap-3 sm:grid-cols-2"><Input label="Father Name" required value={values.fatherName} onChange={(e) => set("fatherName", e.target.value)} /><Input label="Mother Name" value={values.motherName} onChange={(e) => set("motherName", e.target.value)} /></div></section>
      <section><h3 className="mb-3 text-sm font-semibold text-ink">Address Details</h3><div className="grid gap-3 sm:grid-cols-2"><Input className="sm:col-span-2" label="Address" required value={values.address} onChange={(e) => set("address", e.target.value)} /><Input label="District" required value={values.district} onChange={(e) => set("district", e.target.value)} /><Input label="Pin Code" required value={values.pinCode} onChange={(e) => set("pinCode", e.target.value)} /><Select label="State" required value={values.stateId} onChange={(e) => set("stateId", e.target.value)} placeholder="Select state" options={(portal?.states || []).map((state) => ({ value: state.id, label: state.name }))} /></div></section>
      <section><h3 className="mb-3 text-sm font-semibold text-ink">Education Details</h3><div className="grid gap-3 sm:grid-cols-3"><Input label="12th Passing Year" inputMode="numeric" maxLength={4} value={values.hsPassYear} onChange={(e) => set("hsPassYear", e.target.value)} /><Input label="Marks (%)" type="number" min="0" max="100" step="0.01" value={values.hsMarks} onChange={(e) => set("hsMarks", e.target.value)} /><Input label="NEET Score" type="number" min="0" max="720" step="1" value={values.neetScore} onChange={(e) => set("neetScore", e.target.value)} /></div></section>
      <section><h3 className="mb-3 text-sm font-semibold text-ink">College Preferences</h3><div className="grid gap-3 sm:grid-cols-2">{values.collegeIds.map((collegeId, index) => <Select key={index} label={`${index === 0 ? "1st" : "2nd"} Choice`} value={collegeId} onChange={(e) => set("collegeIds", values.collegeIds.map((id, i) => i === index ? e.target.value : id))} placeholder="Choose a college" options={collegeOptions(index)} />)}</div></section>
      <label className="flex items-start gap-2 text-sm text-ink"><input className="mt-1 accent-brand" type="checkbox" checked={values.declarationAccepted} onChange={(e) => set("declarationAccepted", e.target.checked)} /><span>I hereby declare that all the information provided above is true and accurate to the best of my knowledge.</span></label>
      <div className="flex justify-end gap-2 border-t border-borderline pt-4"><Button type="button" variant="secondary" onClick={() => router.push("/student-portal")}>Cancel</Button><Button type="submit" loading={busy}>Save Changes</Button></div>
    </Card></form>
  </div>;
}
