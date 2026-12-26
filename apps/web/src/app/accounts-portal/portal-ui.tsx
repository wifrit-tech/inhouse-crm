import { Badge, statusTone } from "@/components/ui/Badge";
import { humanizeEnum } from "@/lib/cn";

export const portalCard =
  "rounded-[14px] border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]";

export function PortalHeading({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
      <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
    </div>
  );
}

export function PaymentStatusPill({ status }: { status?: string }) {
  return (
    <Badge tone={statusTone(status)} className="border-0">
      {humanizeEnum(status)}
    </Badge>
  );
}
