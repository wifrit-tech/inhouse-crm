"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, CircleAlert, Clock, CreditCard, RefreshCw } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { formatDateTime } from "@/lib/cn";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { BankDetails, ProofForm } from "./BankPayment";
import { openCheckout } from "./checkout";
import { ATTEMPT_STATUS, money, registrationApi, type RegistrationAttempt, type RegistrationPaymentData } from "./registration-payment";

/** Waits before each check after Razorpay's window. After the last one, the webhook or background check confirms it. */
const CHECK_DELAYS_MS = [0, 3_000, 5_000, 8_000];
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const isUnfinished = (attempt?: RegistrationAttempt) => attempt?.status === "STARTED" || attempt?.status === "PROCESSING";

function Notice({ tone, icon: Icon, children }: { tone: "amber" | "rose" | "emerald"; icon: typeof Clock; children: React.ReactNode }) {
  const tones = { amber: "border-amber-200 bg-amber-50 text-amber-800", rose: "border-rose-200 bg-rose-50 text-rose-800", emerald: "border-emerald-200 bg-emerald-50 text-emerald-800" };
  return <div role="status" className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${tones[tone]}`}><Icon className="mt-0.5 h-4 w-4 shrink-0" /><div>{children}</div></div>;
}

/** The student's Payment section: the registration fee in one or more parts. The server decides every result. */
export function RegistrationPayment({ onChanged }: { onChanged: () => void }) {
  const auth = useAuth();
  const [data, setData] = useState<RegistrationPaymentData | null>(null);
  const [failed, setFailed] = useState(false);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const [proofFor, setProofFor] = useState<string | null>(null);
  const section = useRef<HTMLElement>(null);
  const alive = useRef(true);
  // State changes only on the next render, which is too late for a fast second click.
  const acting = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const load = useCallback(async (run: LiveRun) => {
    try {
      const next = await registrationApi.read();
      if (run.isCurrent()) { setData(next); setFailed(false); }
    } catch {
      if (run.kind !== "background" && run.isCurrent()) setFailed(true);
    }
  }, []);
  const reload = useLiveData(load);

  // The registration form sends the student here. The section moves while the page loads, so scroll when it is ready.
  const isReady = data !== null;
  useEffect(() => {
    if (isReady && window.location.hash === "#payment") section.current?.scrollIntoView({ block: "start" });
  }, [isReady]);

  const show = (next: RegistrationPaymentData) => {
    if (!alive.current) return;
    setData(next);
    onChanged();
  };
  /** One action at a time. The section keeps the server's message, because the student must be able to read it again. */
  const run = async (name: string, action: () => Promise<RegistrationPaymentData>) => {
    if (acting.current) return null;
    acting.current = true;
    setBusy(name);
    setProblem("");
    try {
      const next = await action();
      show(next);
      return next;
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Please try again.");
      await reload();
      return null;
    } finally {
      acting.current = false;
      if (alive.current) setBusy(null);
    }
  };

  const confirm = async (attemptId: string, outcome: "done" | "failed" | "closed") => {
    let next = await registrationApi.check(attemptId);
    // Only a finished payment is worth waiting for.
    for (const delay of outcome === "closed" ? [] : CHECK_DELAYS_MS.slice(1)) {
      if (!alive.current || !isUnfinished(next.attempts.find(({ id }) => id === attemptId))) break;
      show(next);
      await wait(delay);
      next = await registrationApi.check(attemptId);
    }
    return next;
  };
  const payOnline = (attempt: RegistrationAttempt) => run("checkout", async () => {
    const outcome = await openCheckout(attempt.checkout!, auth.session?.user.organization?.name ?? "Registration fee");
    return confirm(attempt.id, outcome);
  });
  /** Opens Razorpay straight away when the new attempt uses it. */
  const begin = async (name: string, action: () => Promise<RegistrationPaymentData>) => {
    setProofFor(null);
    const next = await run(name, action);
    const attempt = next?.attempts[0];
    if (attempt?.checkout) void payOnline(attempt);
  };

  const start = (event: React.FormEvent) => {
    event.preventDefault();
    const value = Number(amount), most = data?.fee.remaining ?? 0;
    if (!/^\d+(\.\d{1,2})?$/.test(amount.trim()) || value < 1 || value > most) {
      setProblem(`Enter an amount from ₹1 to ${money(most)}, with at most 2 decimals.`);
      return;
    }
    void begin("start", () => registrationApi.start(value)).then(() => setAmount(""));
  };

  const latest = data?.attempts[0];
  const canPay = data && data.formSaved && !data.isCancelled && !data.hasOpenLink && !isUnfinished(latest) && data.fee.remaining >= 1;
  const canRetry = canPay && latest && (latest.status === "FAILED" || latest.status === "CLOSED") && latest.amount <= data.fee.remaining;
  const proofAttempt = data?.attempts.find(({ id, acceptsProof }) => id === proofFor && acceptsProof);

  const current = (attempt: RegistrationAttempt) => {
    if (attempt.status === "PROCESSING")
      return (
        <Notice tone="amber" icon={Clock}>
          <p className="font-semibold">Your bank has not confirmed {money(attempt.amount)} yet</p>
          <p className="mt-0.5">This is not a failure. Do not pay again. This page updates by itself.</p>
          <Button className="mt-2" size="sm" variant="secondary" icon={<RefreshCw className="h-3.5 w-3.5" />} loading={busy === "check"} disabled={Boolean(busy)} onClick={() => void run("check", () => registrationApi.check(attempt.id))}>Check Status</Button>
        </Notice>
      );
    if (attempt.status !== "STARTED") return null;
    return (
      <div className="space-y-3">
        {attempt.bank && <><BankDetails attempt={attempt} /><ProofForm key={attempt.id} attempt={attempt} onSent={show} /></>}
        {attempt.checkout && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-borderline bg-brand-soft/40 p-4">
            <p className="text-sm font-medium text-ink">{busy === "checkout" ? "Checking your payment. Please wait…" : `Your payment of ${money(attempt.amount)} is not finished.`}</p>
            <Button loading={busy === "checkout"} disabled={Boolean(busy)} icon={<CreditCard className="h-4 w-4" />} onClick={() => void payOnline(attempt)}>Continue Payment</Button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 text-sm text-ink-secondary">
          <span>{attempt.bank ? "Could not transfer the money? If it was deducted, send the UTR above instead." : "Not able to pay this way?"}</span>
          <Button size="sm" variant="secondary" loading={busy === "fail"} disabled={Boolean(busy)} onClick={() => void run("fail", () => registrationApi.fail(attempt.id, ""))}>Payment Failed</Button>
        </div>
      </div>
    );
  };

  return (
    <section id="payment" ref={section} className="scroll-mt-20">
      <Card className="space-y-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-ink">Registration Fee Payment</h2>
          {data?.isComplete && <Badge tone="emerald">Registration complete</Badge>}
        </div>
        {!data ? (
          failed
            ? <p className="text-sm text-ink-secondary">The payment details could not be loaded. <button type="button" className="font-medium text-brand" onClick={() => void reload()}>Try again</button></p>
            : <p className="text-sm text-ink-muted">Loading…</p>
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {([["Total Fee", data.fee.limit], ["Paid", data.fee.paid], ["Pending", data.fee.pending], ["Remaining", data.fee.remaining]] as const).map(([label, value]) => (
                <div key={label} className="rounded-xl bg-subtle p-3"><dt className="text-xs text-ink-secondary">{label}</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums text-ink">{money(value)}</dd></div>
              ))}
            </dl>
            {data.isCancelled && <Notice tone="rose" icon={CircleAlert}>Your registration is cancelled. Contact your counsellor.</Notice>}
            {!data.formSaved && !data.isCancelled && (
              <Notice tone="amber" icon={CircleAlert}>Save your registration form first. The payment opens right after that. <Link className="font-semibold underline" href="/student-portal/form-update">Open the form</Link></Notice>
            )}
            {data.hasOpenLink && <Notice tone="amber" icon={Clock}>You still have an older payment link. Pay with it, or ask your counsellor to cancel it.</Notice>}
            {latest?.status === "PAID" && <Notice tone="emerald" icon={CheckCircle2}>{money(latest.amount)} received.{data.fee.remaining > 0 && ` ${money(data.fee.remaining)} is left.`}</Notice>}
            {latest?.status === "SUBMITTED" && <Notice tone="amber" icon={Clock}>Accounts is checking your payment of {money(latest.amount)}. It counts as paid after that.</Notice>}
            {latest?.status === "REVIEW" && <Notice tone="amber" icon={CircleAlert}>Accounts must check your payment of {money(latest.amount)}. Do not pay it again.</Notice>}
            {problem && <Notice tone="rose" icon={CircleAlert}>{problem}</Notice>}
            {latest && current(latest)}

            {latest && !data.isComplete && (latest.status === "FAILED" || latest.status === "CLOSED") && (
              <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/60 p-4">
                <p className="text-sm font-semibold text-rose-800">Your payment of {money(latest.amount)} through {latest.account} was not completed</p>
                {latest.failReason && <p className="text-sm text-ink-secondary">{latest.failReason}</p>}
                <div className="flex flex-wrap gap-2">
                  {canRetry && <Button size="sm" loading={busy === "same"} disabled={Boolean(busy)} onClick={() => void begin("same", () => registrationApi.retry(latest.id, "SAME"))}>Dobara try karein</Button>}
                  {canRetry && <Button size="sm" variant="secondary" loading={busy === "other"} disabled={Boolean(busy)} onClick={() => void begin("other", () => registrationApi.retry(latest.id, "OTHER"))}>Doosra account</Button>}
                </div>
                <p className="text-xs text-ink-secondary">{latest.kind === "BANK" ? "If the money was deducted, do not pay again. Send its UTR from the list below." : "If the money was deducted, do not pay again. This page shows it as soon as the bank confirms it."}</p>
              </div>
            )}

            {canPay && (
              <form noValidate onSubmit={start} className="flex flex-wrap items-end gap-3">
                <div className="w-full max-w-xs"><Input label="Amount to pay now (₹)" aria-label="Amount to pay now" inputMode="decimal" maxLength={8} value={amount} hint={`Any part up to ${money(data.fee.remaining)}.`} onChange={(event) => setAmount(event.target.value)} /></div>
                <div className="flex gap-2 pb-5">
                  <Button type="button" variant="secondary" disabled={Boolean(busy)} onClick={() => setAmount(String(data.fee.remaining))}>Full Amount</Button>
                  <Button type="submit" loading={busy === "start"} disabled={Boolean(busy)}>Pay Now</Button>
                </div>
              </form>
            )}

            {proofAttempt && !isUnfinished(latest) && (
              <ProofForm key={proofAttempt.id} attempt={proofAttempt} onSent={(next) => { setProofFor(null); show(next); }} />
            )}

            {data.attempts.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-ink">Your Payments</h3>
                <ul className="mt-2 divide-y divide-borderline">
                  {data.attempts.map((attempt) => (
                    <li key={attempt.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium text-ink">{money(attempt.amount)} <span className="font-normal text-ink-secondary">· {attempt.account}</span></p>
                        <p className="break-words text-xs text-ink-muted">{[formatDateTime(attempt.createdAt), attempt.reference && `Ref. ${attempt.reference}`, attempt.failReason].filter(Boolean).join(" · ")}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        {attempt.acceptsProof && attempt.status !== "STARTED" && !isUnfinished(latest) && <Button size="sm" variant="secondary" onClick={() => setProofFor(proofFor === attempt.id ? null : attempt.id)}>Money deducted? Send UTR</Button>}
                        <Badge tone={ATTEMPT_STATUS[attempt.status].tone}>{ATTEMPT_STATUS[attempt.status].label}</Badge>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </Card>
    </section>
  );
}
