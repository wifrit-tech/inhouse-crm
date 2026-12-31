export type ExamType = "WRITTEN" | "INTERVIEW";
export const EXAM_LABELS: Record<ExamType, string> = { WRITTEN: "Written Exam", INTERVIEW: "Interview" };

export interface ExamDetails { name: string; type: ExamType; examAt: Date; meetingUrl: string | null; instructions: string | null }

const inIndia = (value: Date, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", ...options }).format(value);
export const examDate = (value: Date) => inIndia(value, { day: "2-digit", month: "short", year: "numeric" });
export const examTime = (value: Date) => inIndia(value, { hour: "2-digit", minute: "2-digit", hour12: true }).toUpperCase();

/** The text of the email and of the WhatsApp message. Without a student it suits a group. */
export const examMessage = (exam: ExamDetails, organization: string, student?: { fullName: string; college: string }) =>
  [
    student ? `Hello ${student.fullName},` : "Hello,",
    "",
    `Your ${EXAM_LABELS[exam.type]}${student ? ` for ${student.college}` : ""} is scheduled.`,
    "",
    `Exam: ${exam.name}`,
    `Date: ${examDate(exam.examAt)}`,
    `Time: ${examTime(exam.examAt)} (India time)`,
    ...(exam.meetingUrl ? [`Meeting link: ${exam.meetingUrl}`] : []),
    ...(exam.instructions ? ["", exam.instructions] : []),
    "",
    "Please join 10 minutes early.",
    organization,
  ].join("\n");

/** Why the details cannot be sent now, or null. */
export const sendBlock = (exam: ExamDetails, now = new Date()) =>
  exam.examAt <= now
    ? "The exam time has passed. Edit the batch and set a new time."
    : !exam.meetingUrl && !exam.instructions
      ? "Edit the batch and add the meeting link first."
      : null;

/** Digits with the country code, as WhatsApp needs them. Ten digits are an Indian mobile. */
export const whatsappNumber = (phone: string) => {
  const digits = phone.replace(/\D/g, "").replace(/^0+/, "");
  const full = digits.length === 10 ? `91${digits}` : digits;
  return full.length >= 11 && full.length <= 15 ? full : null;
};
