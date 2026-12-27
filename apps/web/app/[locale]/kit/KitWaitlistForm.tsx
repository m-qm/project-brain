"use client";

import { track } from "@vercel/analytics";
import { useState } from "react";

const TEXT = {
  en: {
    label: "Email for kit updates",
    placeholder: "you@yourcompany.com",
    button: "Send me updates",
    sending: "Sending...",
    consentBefore: "I agree to be emailed about the kit. See the ",
    consentLink: "privacy policy",
    consentAfter: ". Unsubscribe anytime.",
    ok: "Got it. Check your inbox for a short confirmation.",
    okNoMail: "Got it. I will email you when there is something new.",
    error: "Something went wrong. Email hello@agentkbase.com.",
    network: "Network error. Try again or email hello@agentkbase.com.",
  },
  es: {
    label: "Email para novedades del kit",
    placeholder: "tu@tuempresa.com",
    button: "Avísame",
    sending: "Enviando...",
    consentBefore: "Acepto recibir emails sobre el kit. Ver la ",
    consentLink: "política de privacidad",
    consentAfter: ". Puedes darte de baja cuando quieras.",
    ok: "Listo. Mira tu correo, te he mandado una confirmación corta.",
    okNoMail: "Listo. Te escribiré cuando haya algo nuevo.",
    error: "Algo ha fallado. Escribe a hello@agentkbase.com.",
    network: "Fallo de red. Inténtalo otra vez o escribe a hello@agentkbase.com.",
  },
};

export function KitWaitlistForm({ source, locale }: { source: string; locale?: string }) {
  const isEs = locale === "es";
  const t = isEs ? TEXT.es : TEXT.en;
  const privacyHref = isEs ? "/es/legal/privacy" : "/legal/privacy";
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState<"idle" | "loading" | "ok" | "error">("idle");
  const [message, setMessage] = useState("");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("loading");
    setMessage("");
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, source, website }),
      });
      const data = (await res.json()) as { error?: string; subscriberNotified?: boolean };
      if (!res.ok) {
        setStatus("error");
        setMessage(isEs ? t.error : (data.error ?? t.error));
        return;
      }
      track("kit_waitlist", { source });
      setStatus("ok");
      setMessage(data.subscriberNotified ? t.ok : t.okNoMail);
      setEmail("");
    } catch {
      setStatus("error");
      setMessage(t.network);
    }
  }

  return (
    <form className="company-brain-form" onSubmit={onSubmit}>
      <input
        type="text"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        value={website}
        onChange={(e) => setWebsite(e.target.value)}
        style={{ position: "absolute", left: "-9999px", width: 1, height: 1, opacity: 0 }}
      />
      <label htmlFor="kit-email" className="company-brain-form-label">
        {t.label}
      </label>
      <div className="company-brain-form-row">
        <input
          id="kit-email"
          type="email"
          autoComplete="email"
          required
          placeholder={t.placeholder}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={status === "loading"}
        />
        <button type="submit" className="btn" disabled={status === "loading" || !consent}>
          {status === "loading" ? t.sending : t.button}
        </button>
      </div>
      <label className="company-brain-form-label">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />{" "}
        {t.consentBefore}
        <a href={privacyHref}>{t.consentLink}</a>
        {t.consentAfter}
      </label>
      {message && (
        <p className={`company-brain-form-msg${status === "error" ? " company-brain-form-msg--error" : ""}`}>{message}</p>
      )}
    </form>
  );
}
