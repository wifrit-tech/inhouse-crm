import { AdmissionPortalShell } from "./portal-shell";

export default function AdmissionPortalLayout({ children }: { children: React.ReactNode }) {
  return <AdmissionPortalShell>{children}</AdmissionPortalShell>;
}
