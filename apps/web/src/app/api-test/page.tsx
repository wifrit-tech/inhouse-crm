import { notFound } from "next/navigation";
import ApiTestClient from "./ApiTestClient";

export const dynamic = "force-dynamic";

export default function ApiTestPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <ApiTestClient />;
}
