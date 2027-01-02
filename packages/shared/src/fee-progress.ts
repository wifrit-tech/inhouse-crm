/** What a fee card shows a student. It has no imports, because the API and the web app use different Zod versions. */
export interface FeeFigures {
  total: number;
  /** Verified money, also the part above the total. */
  paid: number;
  concession?: number;
  /** Sent or started, but not verified yet. */
  pending?: number;
  /** Cheques that were received and are not cleared. */
  chequesPending?: number;
  remaining: number;
  excess: number;
}
export type FeeBadge = "PAID" | "REMAINING" | "CHEQUE_PENDING" | "CHECKING" | "EXCESS";

/** Whole paise, so that sums of rupees compare exactly. */
const paise = (rupees: number) => Math.round(rupees * 100);

/**
 * `percent` and `pendingPercent` are the two parts of the bar and never add up to more than 100. A fee is only PAID when
 * nothing is waiting: money that is being checked and a cheque that is not cleared can still fail.
 */
export const feeProgress = ({ total, paid, concession = 0, pending = 0, chequesPending = 0, remaining, excess }: FeeFigures) => {
  const fee = paise(total), settled = paise(paid) + paise(concession), waiting = paise(pending) + paise(chequesPending);
  // Rounded down, so the bar is full only when everything is paid.
  const share = (part: number) => (fee > 0 ? Math.min(100, Math.max(0, Math.floor((part / fee) * 100))) : 0);
  const percent = share(settled);
  const badges: FeeBadge[] = [];
  if (fee > 0 && settled >= fee && waiting <= 0) badges.push("PAID");
  if (remaining > 0) badges.push("REMAINING");
  if (chequesPending > 0) badges.push("CHEQUE_PENDING");
  if (pending > 0) badges.push("CHECKING");
  if (excess > 0) badges.push("EXCESS");
  return { percent, pendingPercent: Math.min(100 - percent, share(waiting)), badges };
};
