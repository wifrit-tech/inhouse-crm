import { StudentPortalShell } from "./portal-shell";

export default function StudentPortalLayout({ children }: { children: React.ReactNode }) {
  return <StudentPortalShell>{children}</StudentPortalShell>;
}
