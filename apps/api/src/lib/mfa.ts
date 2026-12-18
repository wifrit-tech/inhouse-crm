import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { env } from "./tokens.js";
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const encode32 = (input: Uint8Array) => {
  let bits = 0,
    value = 0,
    out = "";
  for (const byte of input) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) out += alphabet[(value << (5 - bits)) & 31];
  return out;
};
const decode32 = (input: string) => {
  let bits = 0,
    value = 0;
  const out: number[] = [];
  for (const char of input.replace(/=+$/g, "").toUpperCase()) {
    const idx = alphabet.indexOf(char);
    if (idx < 0) throw new Error("Invalid TOTP secret");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
};
export const newTotpSecret = () => encode32(randomBytes(20));
export const encryptSecret = (secret: string) => {
  const key = createHash("sha256").update(env.MFA_ENCRYPTION_KEY).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final(),
  ]);
  return [
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
};
export const decryptSecret = (value: string) => {
  const [iv, tag, body] = value.split(".");
  if (!iv || !tag || !body) throw new Error("Invalid MFA ciphertext");
  const key = createHash("sha256").update(env.MFA_ENCRYPTION_KEY).digest();
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(iv, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(body, "base64url")),
    decipher.final(),
  ]).toString("utf8");
};
export const totpAt = (secret: string, timestamp = Date.now()) => {
  const counter = Math.floor(timestamp / 30_000);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", decode32(secret)).update(msg).digest();
  const offset = hmac[hmac.length - 1]! & 15;
  const n = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(n).padStart(6, "0");
};
export const verifyTotp = (secret: string, code: string) => {
  for (const drift of [-30_000, 0, 30_000]) {
    const expected = Buffer.from(totpAt(secret, Date.now() + drift));
    const actual = Buffer.from(code);
    if (expected.length === actual.length && timingSafeEqual(expected, actual))
      return true;
  }
  return false;
};
export const totpUri = (email: string, secret: string) =>
  `otpauth://totp/CRM:${encodeURIComponent(email)}?secret=${secret}&issuer=CRM&algorithm=SHA1&digits=6&period=30`;
export const recoveryCode = () =>
  randomBytes(6)
    .toString("hex")
    .toUpperCase()
    .match(/.{1,4}/g)!
    .join("-");
export const recoveryHash = (code: string) =>
  createHmac(
    "sha256",
    createHash("sha256")
      .update("crm:mfa-recovery-hash:v1:")
      .update(env.MFA_ENCRYPTION_KEY)
      .digest(),
  )
    .update(code.replace(/-/g, "").toUpperCase())
    .digest("hex");
