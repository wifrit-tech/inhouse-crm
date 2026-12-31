/** The ready-made lead lists; the API decides which leads belong to each. */
export const LEAD_VIEWS = {
  UNTOUCHED: "Untouched",
  INTERESTED: "Interested",
  NOT_SURE: "Not Sure",
  NOT_INTERESTED: "Not Interested / Fake",
  NOT_PICKED: "Call Not Picked",
  REMINDER_TODAY: "Reminders Today",
  OVERDUE: "Overdue Follow-ups",
  REGISTERED: "Registration Done",
  CANCELLED: "Registration Cancelled",
  REFERRAL: "Referral Leads",
} as const;

export type LeadViewId = keyof typeof LEAD_VIEWS;

export const LEAD_SOURCES = [
  { value: "MANUAL", label: "Manual" },
  { value: "WEBSITE", label: "Website" },
  { value: "ADS", label: "Ads" },
  { value: "WHATSAPP", label: "WhatsApp" },
  { value: "META_ADS", label: "Meta Ads" },
  { value: "REFERRAL", label: "Referral" },
  { value: "OTHER", label: "Other" },
  { value: "YOUTUBE", label: "YouTube" },
  { value: "INSTAGRAM", label: "Instagram" },
  { value: "FACEBOOK", label: "Facebook" },
];

export interface LeadDashboard {
  total: number;
  newToday: number;
  views: Record<LeadViewId, number>;
  byStatus: Array<{ status: string; count: number }>;
  bySource: Array<{ source: string; count: number }>;
  byCounsellor: Array<{
    id: string | null;
    name: string | null;
    assigned: number;
    registered: number;
    notInterested: number;
    overdue: number;
  }>;
  branches: Array<{ id: string; name: string }>;
}

/** Turns YYYY-MM-DD date inputs into whole days in India time, as the API counts them. */
export const dateRangeQuery = (from: string, to: string): Record<string, string> => ({
  ...(from ? { dateFrom: `${from}T00:00:00.000+05:30` } : {}),
  ...(to ? { dateTo: `${to}T23:59:59.999+05:30` } : {}),
});

export const todayInIndia = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
