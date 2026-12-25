import { notFound } from "next/navigation";
import UIPreview from "./ui-preview";

export const dynamic = "force-dynamic";

export default function UIpreviewPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <UIPreview />;
}
