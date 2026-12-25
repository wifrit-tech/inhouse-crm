"use client";

import { useState } from "react";
import {
  Badge, Button, Card, Checkbox, Combobox, ConfirmDialog, DataTable, DatePicker, Drawer,
  EmptyState, ErrorState, FileUpload, Input, Modal, PageHeader, Pagination, Select,
  Skeleton, Table, Tabs, Textarea, Toast, useToast,
} from "../../components/ui";

export default function UIPreview() {
  const [tab, setTab] = useState("controls");
  const [modal, setModal] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [page, setPage] = useState(1);
  const toast = useToast();
  const columns = [{ key: "name", header: "Name", render: (row: { name: string; status: string }) => row.name }, { key: "status", header: "Status", render: (row: { name: string; status: string }) => <Badge tone="success">{row.status}</Badge> }];
  const rows = [{ name: "Aarav Sharma", status: "Active" }, { name: "Mira Patel", status: "Active" }];

  return <main className="mx-auto min-h-screen max-w-6xl space-y-8 px-4 py-8 text-neutral-950 sm:px-6 lg:px-8">
    <PageHeader title="UI component preview" description="Development-only catalog of shared CRM components and their states." actions={<Button onClick={() => toast({ title: "Saved successfully", tone: "success" })}>Show toast</Button>} />
    <div className="grid gap-6 md:grid-cols-2">
      <Card title="Buttons and status" description="Primary, secondary, danger, ghost, loading and disabled states."><div className="flex flex-wrap gap-2"><Button>Primary</Button><Button variant="secondary">Secondary</Button><Button variant="danger">Danger</Button><Button variant="ghost">Ghost</Button><Button loading>Loading</Button><Button disabled>Disabled</Button></div><div className="mt-4 flex flex-wrap gap-2">{(["neutral", "success", "warning", "danger", "info"] as const).map((tone) => <Badge key={tone} tone={tone}>{tone}</Badge>)}</div></Card>
      <Card title="Form controls" description="Validation and accessible label examples."><div className="grid gap-4 sm:grid-cols-2"><Input label="Student name" placeholder="Enter a name" /><Input label="Invalid field" error="Please enter a valid value" /><Select label="Program" defaultValue=""><option value="" disabled>Choose a program</option><option>Business</option><option>Engineering</option></Select><Combobox label="College" options={[{ value: "North Campus", label: "North Campus" }, { value: "Central College", label: "Central College" }]} placeholder="Choose or type" /><DatePicker label="Start date" /><Checkbox label="I agree to the terms" /><Textarea label="Notes" placeholder="Add notes" /><FileUpload label="Upload a document" hint="PDF or image" /></div></Card>
      <Card title="Actions and overlays"><div className="flex flex-wrap gap-2"><Button variant="secondary" onClick={() => setModal(true)}>Open modal</Button><Button variant="secondary" onClick={() => setDrawer(true)}>Open drawer</Button><Button variant="danger" onClick={() => setConfirm(true)}>Confirm action</Button></div><div className="mt-4"><Toast title="Inline notification" description="A preview of the shared toast style." tone="info" /></div></Card>
      <Card title="Tabs"><Tabs items={[{ value: "controls", label: "Controls" }, { value: "states", label: "States" }]} value={tab} onChange={setTab} /><div role="tabpanel" id={`panel-${tab}`} className="pt-4 text-sm text-neutral-700">Selected panel: {tab}</div></Card>
      <Card title="Tables"><Table caption="Example student list" headers={["Student", "Program"]} rows={[["Aarav Sharma", "Business"], ["Mira Patel", "Engineering"]]} /><div className="mt-4"><DataTable rows={rows} columns={columns} getRowId={(row) => row.name} /></div></Card>
      <Card title="Loading, empty and error states"><div className="space-y-4"><Skeleton className="h-5 w-2/3" /><EmptyState title="No students yet" description="New registrations will appear here." /><ErrorState title="Could not load students" description="Check your connection and try again." action={<Button variant="secondary">Try again</Button>} /></div></Card>
      <Card title="Pagination"><Pagination page={page} pageSize={10} total={42} onPageChange={setPage} /><p className="mt-3 text-sm text-neutral-700">Current page: {page}</p></Card>
    </div>
    <Modal open={modal} onClose={() => setModal(false)} title="Example modal"><p className="text-sm text-neutral-700">Modal content and focus handling preview.</p></Modal>
    <Drawer open={drawer} onClose={() => setDrawer(false)} title="Example drawer"><p className="text-sm text-neutral-700">Drawer content and focus handling preview.</p></Drawer>
    <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={() => setConfirm(false)} title="Confirm action" description="This is a preview of the confirmation dialog." />
  </main>;
}
