"use client";

import { track } from "@vercel/analytics";
import { useState } from "react";

export function KitWaitlistForm({ source }: { source: string }) {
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
        setMessage(data.error ?? "Something went wrong. Email hello@agentkbase.com.");
        return;
      }
      track("kit_waitlist", { source });
      setStatus("ok");
      setMessage(
        data.subscriberNotified
          ? "Got it. Check your inbox for a short confirmation."
          : "Got it. I will email you when the kit is ready.",
      );
      setEmail("");
    } catch {
      setStatus("error");
      setMessage("Network error. Try again or email hello@agentkbase.com.");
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
        Email for the launch update and the free checklist
      </label>
      <div className="company-brain-form-row">
        <input
          id="kit-email"
          type="email"
          autoComplete="email"
          required
          placeholder="you@yourcompany.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={status === "loading"}
        />
        <button type="submit" className="btn" disabled={status === "loading" || !consent}>
          {status === "loading" ? "Sending..." : "Join the waitlist"}
        </button>
      </div>
      <label className="company-brain-form-label">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />{" "}
        I agree to be emailed about this kit. See the <a href="/legal/privacy">privacy policy</a>. Unsubscribe anytime.
      </label>
      {message && (
        <p className={`company-brain-form-msg${status === "error" ? " company-brain-form-msg--error" : ""}`}>{message}</p>
      )}
    </form>
  );
}
