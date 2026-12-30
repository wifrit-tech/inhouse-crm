import { redirect } from "next/navigation";

/** The Platform Admin sign-in form is shown by /platform itself. */
export default function PlatformLoginPage() {
  redirect("/platform");
}
