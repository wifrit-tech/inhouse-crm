import { istDay } from "@crm/shared";

/** The only rules for how long a visa lasts and until when the student may fly on it. Days are counted in India. */
export const VISA_VALIDITY_DAYS = 90;
/** On this day after the entry date the student can no longer fly, so the day before is the last one. */
export const FLY_LIMIT_DAYS = 45;
/** Days after the entry date on which an alert is sent. */
export const VISA_ALERT_DAYS = [30, 40, FLY_LIMIT_DAYS] as const;
export type VisaAlertDay = (typeof VISA_ALERT_DAYS)[number];

const DAY_MS = 86_400_000;
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
export const addDays = (day: string, days: number) => new Date((dayNumber(day) + days) * DAY_MS).toISOString().slice(0, 10);
/** Dates without a time, such as the entry date and the batch date, are stored at midnight UTC. */
export const calendarDay = (date: Date) => date.toISOString().slice(0, 10);
const shown = (day: string) => day.split("-").reverse().join("-");
const daysText = (days: number) => `${days} ${days === 1 ? "day" : "days"}`;

export interface VisaFacts {
  visaReceived: boolean;
  visaReceivedOn: Date | null;
  ticketBooked: boolean;
  departureAt: Date | null;
  /** The student's batch is marked Fly. */
  batchFlew: boolean;
  batchDate: Date | null;
}

export interface VisaCountdown {
  entryDate: string;
  daysPassed: number;
  daysLeft: number;
  /** The last day the student may fly. */
  flyBy: string;
  flownOn: string | null;
  canFly: boolean;
  /** The same words on every screen and in the exports. */
  text: string;
}

/** Null while there is no received visa with an entry date. After the flight the days stand still. */
export const visaCountdown = (facts: VisaFacts, now = new Date()): VisaCountdown | null => {
  if (!facts.visaReceived || !facts.visaReceivedOn) return null;
  const today = istDay(now);
  const entryDate = calendarDay(facts.visaReceivedOn);
  const flights = [
    facts.ticketBooked && facts.departureAt && (facts.batchFlew || facts.departureAt <= now) ? istDay(facts.departureAt) : null,
    facts.batchFlew && facts.batchDate ? calendarDay(facts.batchDate) : null,
  ];
  // A flight before the entry date was on an earlier visa.
  const flownOn = flights.find((day) => day && day >= entryDate) ?? null;
  const until = flownOn && flownOn < today ? flownOn : today;
  const daysPassed = Math.max(0, dayNumber(until) - dayNumber(entryDate));
  const daysLeft = Math.max(0, VISA_VALIDITY_DAYS - daysPassed);
  const left = daysLeft ? `${daysText(daysLeft)} left` : "Expired";
  return {
    entryDate,
    daysPassed,
    daysLeft,
    flyBy: addDays(entryDate, FLY_LIMIT_DAYS - 1),
    flownOn,
    canFly: !flownOn && daysPassed < FLY_LIMIT_DAYS,
    text: [`Entry: ${shown(entryDate)}`, left, ...(flownOn ? [`Flown: ${shown(flownOn)}`] : [])].join(" · "),
  };
};

/** Why the student cannot join a batch that departs on this date, or null when they can. A visa still to come blocks nothing. */
export const batchBlockReason = (visa: VisaCountdown | null, batchDate: Date): string | null => {
  if (!visa) return null;
  if (!visa.flownOn && !visa.canFly)
    return `${FLY_LIMIT_DAYS} days have passed since the visa entry date (${shown(visa.entryDate)}). They must reapply for the visa.`;
  const departs = calendarDay(batchDate);
  return departs > visa.flyBy
    ? `The batch departs on ${shown(departs)}, but the last day to fly on this visa is ${shown(visa.flyBy)}. Choose an earlier batch.`
    : null;
};

/** The latest alert that is due. After a stop of the server only this one is sent, not the ones before it. */
export const dueVisaAlert = (daysPassed: number): VisaAlertDay | null =>
  VISA_ALERT_DAYS.filter((day) => daysPassed >= day).at(-1) ?? null;

/** The days are the real ones, so an alert that is sent late is still correct. */
export const visaAlertMessage = (alert: VisaAlertDay, daysPassed: number, studentName: string, reader: "student" | "staff") => {
  const left = Math.max(0, FLY_LIMIT_DAYS - daysPassed);
  const are = left === 1 ? "is" : "are";
  const text = {
    30: `${daysPassed} days of your visa have passed. ${daysText(left)} ${are} left to fly.`,
    40: `Only ${daysText(left)} ${are} left to fly. ${reader === "student" ? "Contact your counsellor." : "Contact the student and add them to a batch before the deadline."}`,
    45: "You cannot fly on this visa now. Please reapply for the visa.",
  }[alert];
  return `${studentName}: ${text}`;
};
