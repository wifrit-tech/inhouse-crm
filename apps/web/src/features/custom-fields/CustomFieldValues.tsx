import { answerText, type CustomFieldAnswer } from "./types";

/** The extra fields of a record for people who cannot change them. */
export function CustomFieldValues({ answers }: { answers: CustomFieldAnswer[] }) {
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {answers.map((answer) => (
        <div key={answer.id} className="min-w-0 rounded-xl border border-borderline bg-slate-50/70 p-3">
          <dt className="text-[11px] font-medium text-ink-muted">{answer.label}</dt>
          <dd className="mt-0.5 break-words text-sm font-medium text-ink">{answerText(answer) || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
