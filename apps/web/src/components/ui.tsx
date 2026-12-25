"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type RefObject,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { AlertCircle, Check, ChevronLeft, ChevronRight, LoaderCircle, Upload, X } from "lucide-react";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost"; loading?: boolean };
export function Button({ variant = "primary", loading, disabled, className = "", children, ...props }: ButtonProps) {
  const styles = { primary: "bg-primary text-white hover:bg-primary-hover", secondary: "border border-neutral-500 bg-white text-neutral-800 hover:bg-neutral-100", danger: "bg-danger text-white hover:bg-red-800", ghost: "text-neutral-700 hover:bg-neutral-100" };
  return <button {...props} disabled={disabled || loading} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-55 ${styles[variant]} ${className}`}>
    {loading && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}{children}
  </button>;
}

export function FieldError({ id, children }: { id?: string; children?: ReactNode }) {
  return children ? <p id={id} role="alert" className="mt-1.5 flex items-start gap-1.5 text-sm text-rose-700"><AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />{children}</p> : null;
}
type InputProps = InputHTMLAttributes<HTMLInputElement> & { label?: string; error?: string; hint?: string };
export function Input({ label, error, hint, id, className = "", ...props }: InputProps) {
  const generatedId = useId(); const fieldId = id ?? generatedId; const hintId = `${fieldId}-hint`; const errorId = `${fieldId}-error`;
  return <label htmlFor={fieldId} className="block text-sm font-medium text-slate-800">{label}{props.required && <span className="ml-1 text-rose-700" aria-label="required">*</span>}
    <input {...props} id={fieldId} aria-invalid={Boolean(error)} aria-describedby={[hint ? hintId : "", error ? errorId : ""].filter(Boolean).join(" ") || undefined} className={`mt-1.5 min-h-11 w-full rounded-control border bg-white px-3.5 text-sm text-neutral-950 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15 ${error ? "border-danger" : "border-neutral-500"} ${className}`} />
    {hint && <span id={hintId} className="mt-1 block text-xs font-normal text-neutral-700">{hint}</span>}<FieldError id={errorId}>{error}</FieldError>
  </label>;
}
type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & { label?: string; error?: string; hint?: string };
export function Select({ label, error, hint, id, className = "", children, ...props }: SelectProps) {
  const generatedId = useId(); const fieldId = id ?? generatedId; const hintId = `${fieldId}-hint`; const errorId = `${fieldId}-error`;
  return <label htmlFor={fieldId} className="block text-sm font-medium text-slate-800">{label}{props.required && <span className="ml-1 text-rose-700" aria-label="required">*</span>}
    <select {...props} id={fieldId} aria-invalid={Boolean(error)} aria-describedby={[hint ? hintId : "", error ? errorId : ""].filter(Boolean).join(" ") || undefined} className={`mt-1.5 min-h-11 w-full rounded-control border bg-white px-3.5 text-sm text-neutral-950 outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 ${error ? "border-danger" : "border-neutral-500"} ${className}`}>{children}</select>
    {hint && <span id={hintId} className="mt-1 block text-xs font-normal text-neutral-700">{hint}</span>}<FieldError id={errorId}>{error}</FieldError>
  </label>;
}

export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "danger" | "warning" | "success" | "info"; children: ReactNode }) {
  const toneClass = { neutral: "bg-slate-100 text-slate-700", danger: "bg-rose-100 text-rose-800", warning: "bg-amber-100 text-amber-900", success: "bg-emerald-100 text-emerald-900", info: "bg-teal-100 text-teal-900" };
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${toneClass[tone]}`}>{children}</span>;
}
export function Skeleton({ className = "h-4 w-full" }: { className?: string }) { return <div aria-hidden="true" className={`animate-pulse rounded-lg bg-slate-200 ${className}`} />; }
export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) { return <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center"><p className="font-semibold text-slate-900">{title}</p>{description && <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">{description}</p>}{action && <div className="mt-4">{action}</div>}</div>; }

export type ToastMessage = { title: string; description?: string; tone?: "success" | "error" | "warning" | "info"; duration?: number };
type ToastEntry = ToastMessage & { id: number };
type ConfirmRequest = { title: string; description: string; confirmLabel?: string };
type ConfirmEntry = ConfirmRequest & { resolve: (confirmed: boolean) => void };
type ToastContextValue = { toast: (message: ToastMessage) => void; dismiss: (id: number) => void; confirm: (request: ConfirmRequest) => Promise<boolean> };
const ToastContext = createContext<ToastContextValue | null>(null);
export function UIProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastEntry[]>([]); const reducedMotion = useReducedMotion();
  const [confirmation, setConfirmation] = useState<ConfirmEntry | null>(null);
  const dismiss = useCallback((id: number) => setItems((current) => current.filter((item) => item.id !== id)), []);
  const toast = useCallback((message: ToastMessage) => {
    const id = Date.now() + Math.random(); const item = { ...message, id }; setItems((current) => [...current, item]);
    if (message.tone !== "error") window.setTimeout(() => dismiss(id), message.duration ?? 4000);
  }, [dismiss]);
  const confirm = useCallback((request: ConfirmRequest) => new Promise<boolean>((resolve) => setConfirmation({ ...request, resolve })), []);
  const value = useMemo(() => ({ toast, dismiss, confirm }), [toast, dismiss, confirm]);
  const closeConfirmation = useCallback((confirmed: boolean) => { confirmation?.resolve(confirmed); setConfirmation(null); }, [confirmation]);
  return <ToastContext.Provider value={value}>{children}<div aria-live="polite" aria-atomic="false" className="pointer-events-none fixed right-4 top-4 z-[100] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2">
    <AnimatePresence>{items.map((item) => <motion.div key={item.id} role={item.tone === "error" ? "alert" : "status"} initial={{ opacity: 0, y: reducedMotion ? 0 : -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: reducedMotion ? 0 : -8 }} transition={{ duration: reducedMotion ? 0 : 0.18 }} className={`pointer-events-auto rounded-2xl border bg-white p-4 shadow-xl ${item.tone === "error" ? "border-rose-200" : item.tone === "success" ? "border-emerald-200" : item.tone === "warning" ? "border-amber-200" : "border-slate-200"}`}>
      <div className="flex items-start gap-3"><span className={`mt-0.5 ${item.tone === "error" ? "text-rose-700" : item.tone === "success" ? "text-emerald-700" : item.tone === "warning" ? "text-amber-700" : "text-teal-700"}`}>{item.tone === "success" ? <Check size={18} /> : <AlertCircle size={18} />}</span><div className="min-w-0 flex-1"><p className="text-sm font-semibold text-slate-900">{item.title}</p>{item.description && <p className="mt-1 text-sm text-slate-600">{item.description}</p>}</div><button aria-label="Dismiss notification" onClick={() => dismiss(item.id)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"><X size={16} /></button></div>
    </motion.div>)}</AnimatePresence></div><ConfirmDialog open={Boolean(confirmation)} onClose={() => closeConfirmation(false)} onConfirm={() => closeConfirmation(true)} title={confirmation?.title ?? "Confirm action"} description={confirmation?.description ?? "Continue with this action?"} confirmLabel={confirmation?.confirmLabel} /></ToastContext.Provider>;
}
export function useToast() { const context = useContext(ToastContext); if (!context) throw new Error("useToast must be used inside UIProvider"); return context.toast; }
export function useConfirm() { const context = useContext(ToastContext); if (!context) throw new Error("useConfirm must be used inside UIProvider"); return context.confirm; }

export function safeUserMessage(message: unknown, fallback: string) {
  if (typeof message !== "string") return fallback;
  const value = message.trim();
  if (!value || value.length > 240 || /\b(stack trace|exception|prisma|sql|database|query failed|internal server error|502|503|504|networkerror|fetch failed|undefined|null)\b/i.test(value)) return fallback;
  return value;
}

function useDialogFocus(open: boolean, close: () => void, ref: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null; const root = ref.current;
    const focusable = () => Array.from(root?.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? []);
    focusable()[0]?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); close(); }
      if (event.key !== "Tab") return;
      const nodes = focusable(); if (!nodes.length) { event.preventDefault(); root?.focus(); return; }
      if (event.shiftKey && document.activeElement === nodes[0]) { event.preventDefault(); nodes.at(-1)?.focus(); }
      else if (!event.shiftKey && document.activeElement === nodes.at(-1)) { event.preventDefault(); nodes[0]?.focus(); }
    };
    document.addEventListener("keydown", onKeyDown); return () => { document.removeEventListener("keydown", onKeyDown); previous?.focus(); };
  }, [open, close, ref]);
}
type ModalProps = { open: boolean; onClose: () => void; title: string; children: ReactNode; size?: "sm" | "md" | "lg" };
export function Modal({ open, onClose, title, children, size = "md" }: ModalProps) {
  const ref = useRef<HTMLDivElement>(null); const reducedMotion = useReducedMotion(); useDialogFocus(open, onClose, ref);
  return <AnimatePresence>{open && <motion.div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reducedMotion ? 0 : 0.18 }} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <motion.section ref={ref} role="dialog" aria-modal="true" aria-labelledby="crm-modal-title" tabIndex={-1} initial={{ opacity: 0, y: reducedMotion ? 0 : 8, scale: reducedMotion ? 1 : 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: reducedMotion ? 0 : 8 }} transition={{ duration: reducedMotion ? 0 : 0.2 }} className={`max-h-[calc(100dvh-2rem)] w-full overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6 ${size === "sm" ? "max-w-md" : size === "lg" ? "max-w-3xl" : "max-w-xl"}`}>
      <div className="mb-4 flex items-center justify-between gap-4"><h2 id="crm-modal-title" className="text-lg font-semibold text-slate-950">{title}</h2><button aria-label="Close dialog" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"><X size={18} /></button></div>{children}
    </motion.section></motion.div>}</AnimatePresence>;
}
export function Drawer({ open, onClose, title, children }: Omit<ModalProps, "size">) {
  const ref = useRef<HTMLDivElement>(null); const reducedMotion = useReducedMotion(); useDialogFocus(open, onClose, ref);
  return <AnimatePresence>{open && <motion.div className="fixed inset-0 z-50 bg-slate-950/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <motion.section ref={ref} role="dialog" aria-modal="true" aria-labelledby="crm-drawer-title" tabIndex={-1} initial={{ x: reducedMotion ? 0 : "100%" }} animate={{ x: 0 }} exit={{ x: reducedMotion ? 0 : "100%" }} transition={{ duration: reducedMotion ? 0 : 0.22 }} className="ml-auto flex h-full w-full max-w-xl flex-col overflow-y-auto bg-white shadow-2xl">
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4"><h2 id="crm-drawer-title" className="text-lg font-semibold">{title}</h2><button aria-label="Close drawer" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"><X size={18} /></button></div><div className="flex-1 p-5">{children}</div>
    </motion.section></motion.div>}</AnimatePresence>;
}
export function ConfirmDialog({ open, onClose, onConfirm, title, description, confirmLabel = "Confirm", loading = false }: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; description: string; confirmLabel?: string; loading?: boolean }) {
  return <Modal open={open} onClose={onClose} title={title} size="sm"><p className="text-sm leading-6 text-slate-600">{description}</p><div className="mt-6 flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" loading={loading} onClick={onConfirm}>{confirmLabel}</Button></div></Modal>;
}

export function Pagination({ page, pageSize, total, onPageChange, onPageSizeChange }: { page: number; pageSize: number; total: number; onPageChange: (page: number) => void; onPageSizeChange?: (size: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize)); const from = total === 0 ? 0 : (page - 1) * pageSize + 1; const to = Math.min(page * pageSize, total);
  return <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-sm"><p className="text-slate-600">Showing {from}–{to} of {total}</p><div className="flex items-center gap-2"><label className="flex items-center gap-2 text-slate-600">Rows<select aria-label="Rows per page" value={pageSize} onChange={(event) => onPageSizeChange?.(Number(event.target.value))} className="min-h-9 rounded-lg border border-slate-300 bg-white px-2 text-slate-800">{[10, 20, 50, 100].map((size) => <option key={size}>{size}</option>)}</select></label><Button variant="secondary" aria-label="Previous page" disabled={page <= 1} onClick={() => onPageChange(page - 1)} className="min-h-9 px-2"><ChevronLeft size={16} /></Button><span aria-live="polite" className="min-w-16 text-center text-slate-700">{page} / {pages}</span><Button variant="secondary" aria-label="Next page" disabled={page >= pages} onClick={() => onPageChange(page + 1)} className="min-h-9 px-2"><ChevronRight size={16} /></Button></div></div>;
}

export function SearchFilterBar({ value, onSearch, filters = [], onRemoveFilter, onReset, placeholder = "Search" }: { value: string; onSearch: (value: string) => void; filters?: Array<{ id: string; label: string }>; onRemoveFilter?: (id: string) => void; onReset?: () => void; placeholder?: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => { const timer = window.setTimeout(() => onSearch(draft.trim()), 300); return () => window.clearTimeout(timer); }, [draft, onSearch]);
  return <div className="space-y-3"><label className="block"><span className="sr-only">{placeholder}</span><input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={placeholder} className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15 sm:max-w-sm" /></label>{filters.length > 0 && <div className="flex flex-wrap items-center gap-2">{filters.map((filter) => <motion.span layout key={filter.id} className="inline-flex items-center gap-1 rounded-full bg-teal-50 py-1 pl-3 pr-1.5 text-xs font-medium text-teal-900">{filter.label}<button onClick={() => onRemoveFilter?.(filter.id)} aria-label={`Remove ${filter.label} filter`} className="rounded-full p-1 hover:bg-teal-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"><X size={13} /></button></motion.span>)}<Button variant="ghost" onClick={onReset} className="min-h-8 px-2 text-xs">Reset filters</Button></div>}</div>;
}

export type DataColumn<T> = { key: string; header: string; render: (row: T) => ReactNode; sortable?: boolean };
export function DataTable<T>({ rows, columns, getRowId, loading, error, onRetry, emptyTitle = "No records found", sortKey, sortDirection, onSort, page, pageSize, total, onPageChange, onPageSizeChange }: { rows: T[]; columns: DataColumn<T>[]; getRowId: (row: T) => string; loading?: boolean; error?: string; onRetry?: () => void; emptyTitle?: string; sortKey?: string; sortDirection?: "asc" | "desc"; onSort?: (key: string) => void; page?: number; pageSize?: number; total?: number; onPageChange?: (page: number) => void; onPageSizeChange?: (size: number) => void }) {
  if (error) return <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-5"><p className="font-semibold text-rose-900">Could not load this list</p><p className="mt-1 text-sm text-rose-800">{error}</p>{onRetry && <Button variant="secondary" onClick={onRetry} className="mt-3">Try again</Button>}</div>;
  return <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="overflow-x-auto"><table className="min-w-full border-collapse text-left text-sm"><thead className="sticky top-0 z-[1] bg-slate-50 text-xs uppercase tracking-wide text-slate-600"><tr>{columns.map((column) => <th key={column.key} scope="col" className="whitespace-nowrap border-b border-slate-200 px-4 py-3">{column.sortable ? <button onClick={() => onSort?.(column.key)} aria-label={`Sort by ${column.header}${sortKey === column.key ? `, currently ${sortDirection ?? "ascending"}` : ""}`} className="font-semibold hover:text-teal-800">{column.header}{sortKey === column.key ? sortDirection === "asc" ? " ↑" : " ↓" : ""}</button> : column.header}</th>)}</tr></thead><tbody>{loading ? Array.from({ length: 5 }, (_, index) => <tr key={`skeleton-${index}`}><td colSpan={columns.length} className="border-b border-slate-100 px-4 py-4"><Skeleton className="h-5 w-full" /></td></tr>) : rows.length ? rows.map((row) => <tr key={getRowId(row)} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">{columns.map((column) => <td key={column.key} className="px-4 py-3.5 text-slate-800">{column.render(row)}</td>)}</tr>) : <tr><td colSpan={columns.length} className="px-4 py-8"><EmptyState title={emptyTitle} /></td></tr>}</tbody></table></div>{page !== undefined && pageSize !== undefined && total !== undefined && onPageChange && <Pagination page={page} pageSize={pageSize} total={total} onPageChange={onPageChange} onPageSizeChange={onPageSizeChange} />}</div>;
}

export function Tabs({ items, value, onChange }: { items: Array<{ value: string; label: string }>; value: string; onChange: (value: string) => void }) {
  const reducedMotion = useReducedMotion();
  return <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-slate-200">{items.map((item) => <button key={item.value} id={`tab-${item.value}`} role="tab" aria-selected={value === item.value} aria-controls={`panel-${item.value}`} onClick={() => onChange(item.value)} className={`relative min-h-11 whitespace-nowrap px-3 text-sm font-medium ${value === item.value ? "text-teal-800" : "text-slate-600 hover:text-slate-900"}`}>{item.label}{value === item.value && <motion.span layoutId="crm-tab-indicator" transition={{ duration: reducedMotion ? 0 : 0.18 }} className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-teal-700" />}</button>)}</div>;
}

type LabeledControl = { label?: string; error?: string; hint?: string; id?: string; className?: string };
export function Combobox({ label, error, hint, id, options, ...props }: LabeledControl & Omit<InputHTMLAttributes<HTMLInputElement>, "list"> & { options: Array<{ value: string; label: string }> }) {
  const generatedId = useId(); const fieldId = id ?? generatedId; const listId = `${fieldId}-options`;
  return <label htmlFor={fieldId} className="block text-sm font-medium text-neutral-800">{label}<input {...props} id={fieldId} list={listId} aria-invalid={Boolean(error)} className={`mt-1.5 min-h-11 w-full rounded-control border bg-white px-3.5 text-sm text-neutral-950 outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 ${error ? "border-danger" : "border-neutral-500"} ${props.className ?? ""}`} /><datalist id={listId}>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</datalist>{hint && <span className="mt-1 block text-xs text-neutral-700">{hint}</span>}<FieldError>{error}</FieldError></label>;
}
export function DatePicker({ label, error, hint, ...props }: LabeledControl & InputHTMLAttributes<HTMLInputElement>) { return <Input {...props} type="date" label={label} error={error} hint={hint} />; }
export function Textarea({ label, error, hint, id, className = "", ...props }: LabeledControl & React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const generatedId = useId(); const fieldId = id ?? generatedId;
  return <label htmlFor={fieldId} className="block text-sm font-medium text-neutral-800">{label}<textarea {...props} id={fieldId} aria-invalid={Boolean(error)} className={`mt-1.5 min-h-24 w-full rounded-control border bg-white px-3.5 py-3 text-sm text-neutral-950 outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 ${error ? "border-danger" : "border-neutral-500"} ${className}`} />{hint && <span className="mt-1 block text-xs text-neutral-700">{hint}</span>}<FieldError>{error}</FieldError></label>;
}
export function Checkbox({ label, error, hint, id, className = "", ...props }: LabeledControl & InputHTMLAttributes<HTMLInputElement>) {
  const generatedId = useId(); const fieldId = id ?? generatedId;
  return <div><label htmlFor={fieldId} className="inline-flex items-center gap-2.5 text-sm font-medium text-neutral-800"><input {...props} id={fieldId} type="checkbox" aria-invalid={Boolean(error)} className={`size-4 rounded border-2 border-neutral-500 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${className}`} />{label}</label>{hint && <p className="ml-6 mt-1 text-xs text-neutral-700">{hint}</p>}<FieldError>{error}</FieldError></div>;
}
export function FileUpload({ label, hint, error, id, className = "", ...props }: LabeledControl & InputHTMLAttributes<HTMLInputElement>) {
  const generatedId = useId(); const fieldId = id ?? generatedId;
  return <div><label htmlFor={fieldId} className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed border-neutral-500 bg-white px-4 py-5 text-center text-sm font-medium text-neutral-800 hover:bg-neutral-100"><Upload aria-hidden="true" className="size-5 text-primary" />{label ?? "Choose a file"}<input {...props} id={fieldId} type="file" aria-invalid={Boolean(error)} className={`sr-only ${className}`} /></label>{hint && <p className="mt-1 text-xs text-neutral-700">{hint}</p>}<FieldError>{error}</FieldError></div>;
}
export function Card({ title, description, children, className = "" }: { title?: string; description?: string; children: ReactNode; className?: string }) { return <section className={`rounded-card border border-neutral-300 bg-white p-5 shadow-card ${className}`}>{(title || description) && <header className="mb-4"><h2 className="text-lg font-semibold text-neutral-950">{title}</h2>{description && <p className="mt-1 text-sm text-neutral-700">{description}</p>}</header>}{children}</section>; }
export function Table({ headers, rows, caption, className = "" }: { headers: ReactNode[]; rows: ReactNode[][]; caption?: string; className?: string }) { return <div className={`overflow-x-auto rounded-card border border-neutral-300 bg-white ${className}`}><table className="min-w-full border-collapse text-left text-sm"><caption className="sr-only">{caption}</caption><thead className="bg-neutral-100 text-neutral-700"><tr>{headers.map((header, index) => <th key={index} scope="col" className="border-b border-neutral-300 px-4 py-3 font-semibold">{header}</th>)}</tr></thead><tbody>{rows.map((row, rowIndex) => <tr key={rowIndex} className="last:[&>td]:border-b-0">{row.map((cell, cellIndex) => <td key={cellIndex} className="border-b border-neutral-300 px-4 py-3 text-neutral-800">{cell}</td>)}</tr>)}</tbody></table></div>; }
export function Toast({ title, description, tone = "info", onDismiss }: ToastMessage & { onDismiss?: () => void }) { const styles = { info: "border-info/30 bg-info-soft text-info", success: "border-success/30 bg-success-soft text-success", warning: "border-warning/30 bg-warning-soft text-warning", error: "border-danger/30 bg-danger-soft text-danger" }; return <div role={tone === "error" ? "alert" : "status"} className={`flex items-start gap-3 rounded-card border p-4 ${styles[tone]}`}><AlertCircle aria-hidden="true" className="mt-0.5 size-5 shrink-0" /><div className="min-w-0 flex-1"><p className="text-sm font-semibold">{title}</p>{description && <p className="mt-1 text-sm text-neutral-700">{description}</p>}</div>{onDismiss && <button type="button" onClick={onDismiss} aria-label="Dismiss notification" className="rounded-control p-1 hover:bg-black/5"><X size={16} /></button>}</div>; }
export function ErrorState({ title = "Something went wrong", description, action }: { title?: string; description?: string; action?: ReactNode }) { return <div role="alert" className="rounded-card border border-danger/30 bg-danger-soft px-6 py-10 text-center"><p className="font-semibold text-danger">{title}</p>{description && <p className="mx-auto mt-1 max-w-md text-sm text-neutral-700">{description}</p>}{action && <div className="mt-4">{action}</div>}</div>; }
export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) { return <header className="mb-6 flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-2xl font-bold tracking-tight text-neutral-950 sm:text-3xl">{title}</h1>{description && <p className="mt-1 text-sm text-neutral-700">{description}</p>}</div>{actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}</header>; }
