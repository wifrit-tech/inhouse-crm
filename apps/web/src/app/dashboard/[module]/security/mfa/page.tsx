"use client";
import Image from "next/image";
import { useState } from "react";
import { useEffect } from "react";
import { api, csrfFetch } from "../../../../../lib/api";
import { Button, Input, useToast } from "../../../../../components/ui";
export default function MfaPage() {
  const toast = useToast();
  const [qr, setQr] = useState("");
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [authorized, setAuthorized] = useState(false);
  useEffect(() => {
    let active = true;
    const refresh = () =>
      void csrfFetch(`${api}/api/auth/me`, { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((profile) => {
          if (active)
            setAuthorized(
              Boolean(
                profile?.permissions?.["security:mfa"] &&
                profile.permissions["security:mfa"] !== "NONE",
              ),
            );
        })
        .catch(() => {
          if (active) setAuthorized(false);
        });
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
    };
  }, []);
  async function begin() {
    const r = await csrfFetch(`${api}/api/auth/mfa/setup`, {
      method: "POST",
      credentials: "include",
    });
    if (r.ok) {
      const data = await r.json();
      setQr(data.qrCode);
    } else { setMessage("Sign in again to configure MFA."); toast({ title: "Sign in again to configure MFA.", tone: "error" }); }
  }
  async function confirm(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const r = await csrfFetch(`${api}/api/auth/mfa/confirm`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const data = await r.json();
    if (r.ok) {
      setCodes(data.recoveryCodes);
      setMessage("MFA is enabled. Save these recovery codes now.");
      toast({ title: "MFA is enabled. Save your recovery codes.", tone: "success" });
    } else { setMessage("That code was not accepted."); toast({ title: "That code was not accepted.", tone: "error" }); }
  }
  if (!authorized) return null;
  return (
    <main className="mx-auto max-w-xl px-6 py-16">
      <h1 className="text-3xl font-semibold">Multi-factor authentication</h1>
      <p className="mt-2 text-slate-600">
        Use an authenticator app for an additional sign-in check.
      </p>
      {!qr && (
        <button
          onClick={begin}
          className="mt-6 rounded-lg bg-indigo-700 px-4 py-3 text-white"
        >
          Set up MFA
        </button>
      )}
      {qr && (
        <>
          <Image
            className="mt-6 h-48 w-48"
            src={qr}
            alt="Authenticator setup QR code"
            width={192}
            height={192}
            unoptimized
          />
          <form className="mt-5 flex gap-3" onSubmit={confirm}>
            <Input
              label="Authenticator code"
              className="p-3"
              inputMode="numeric"
              placeholder="6-digit code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
            /><Button type="submit">
              Confirm
            </Button>
          </form>
        </>
      )}
      {message && (
        <p className="mt-5" role="status">
          {message}
        </p>
      )}
      {codes.length > 0 && (
        <ul className="mt-3 grid grid-cols-2 gap-2 font-mono">
          {codes.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </main>
  );
}
