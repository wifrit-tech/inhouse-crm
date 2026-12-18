import Link from "next/link";
export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center gap-5 px-8">
      <p className="text-sm font-semibold uppercase tracking-[0.2em] text-indigo-700">
        CRM Workspace
      </p>
      <h1 className="text-5xl font-semibold tracking-tight">
        Customer relationships, in one place.
      </h1>
      <p className="max-w-xl text-lg text-slate-600">
        A secure, organization-scoped CRM foundation for leads, contacts,
        companies, deals, tasks, and reporting.
      </p>
      <div>
        <Link
          className="rounded-lg bg-indigo-700 px-5 py-3 font-medium text-white"
          href="/login"
        >
          Sign in
        </Link>
      </div>
    </main>
  );
}
