/** The only password rule, used by the API and the web app. It has no imports, because the two use different Zod versions. */
export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_HINT = `At least ${PASSWORD_MIN_LENGTH} characters with uppercase, lowercase, a number and a special character.`;
/** bcrypt ignores everything after this many bytes. */
const PASSWORD_MAX_BYTES = 72;

/** Returns what to fix, or an empty string when the password is allowed. Never used at sign-in, so older passwords keep working. */
export function passwordPolicyError(password: string): string {
  if (password.length < PASSWORD_MIN_LENGTH) return `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`;
  if (!/[a-z]/.test(password)) return "Password must include a lowercase letter.";
  if (!/[A-Z]/.test(password)) return "Password must include an uppercase letter.";
  if (!/[0-9]/.test(password)) return "Password must include a number.";
  if (!/[^A-Za-z0-9]/.test(password)) return "Password must include a special character.";
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) return `Password must be at most ${PASSWORD_MAX_BYTES} bytes.`;
  return "";
}
