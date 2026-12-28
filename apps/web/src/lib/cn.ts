import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDate(value?: string | Date | null): string {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatDateTime(value?: string | Date | null): string {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatCurrency(amount?: number | string | null): string {
  if (amount === null || amount === undefined || amount === "") return "—";
  const num = Number(amount);
  if (Number.isNaN(num)) return String(amount);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(num);
}

export function humanizeEnum(value?: string | null): string {
  if (!value) return "—";
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Backend lookup fields arrive as `{ code, label }` objects or plain strings. */
export type StatusRef = string | { code?: string | null; label?: string | null } | null | undefined;

export function statusCodeOf(value: StatusRef): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  return value.code || value.label || "";
}

export function statusLabelOf(value: StatusRef): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  return value.label || value.code || "";
}

/** Matches backend passwordSchema (packages/shared/src/auth.ts). */
export function passwordPolicyError(password: string): string {
  if (password.length < 12) return "Password must be at least 12 characters.";
  if (!/[a-z]/.test(password)) return "Password must include a lowercase letter.";
  if (!/[A-Z]/.test(password)) return "Password must include an uppercase letter.";
  if (!/[0-9]/.test(password)) return "Password must include a number.";
  if (!/[^A-Za-z0-9]/.test(password)) return "Password must include a special character.";
  if (new TextEncoder().encode(password).length > 72) return "Password must be at most 72 bytes.";
  return "";
}

/** Shared India-specific phone check matching backend schema */
export function isValidIndiaPhone(raw: string): boolean {
  const digits = raw.replace(/[\s\-()]/g, "").replace(/^\+/, "");
  return (
    /^\d{10}$/.test(digits) ||
    /^0\d{10}$/.test(digits) ||
    /^91\d{10}$/.test(digits)
  );
}
