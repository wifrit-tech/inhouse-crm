export type AdmissionCollegesViewState = "loading" | "error" | "empty" | "ready";

export const admissionCollegesViewState = (
  items: readonly unknown[],
  loading: boolean,
  error: string,
): AdmissionCollegesViewState => {
  if (loading) return "loading";
  if (error) return "error";
  return items.length === 0 ? "empty" : "ready";
};
