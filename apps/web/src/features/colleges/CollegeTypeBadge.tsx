import { Badge } from "@/components/ui/Badge";
import type { CollegeRecord } from "@/lib/types";

/** Self: direct admissions. Other: through a mediator. */
export function CollegeTypeBadge({ type }: { type: CollegeRecord["collegeType"] }) {
  if (!type) return <Badge tone="slate">Not set</Badge>;
  return <Badge tone={type === "SELF" ? "emerald" : "amber"}>{type === "SELF" ? "Self" : "Other"}</Badge>;
}
