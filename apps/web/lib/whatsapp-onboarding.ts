/**
 * WhatsApp plumbing that is not the agent: the number, the public chat link, the
 * shape of a Cloud API webhook, and the lead email.
 *
 * The conversation itself lives in `whatsapp-chat.ts` (shared engine in
 * `lead-chat.ts`). The old fixed five-question form is gone: it asked the same
 * questions in the same order whatever the person said, and it forgot the
 * thread between messages on Vercel.
 */
/** Digits only, country code included. Empty when the number is not usable. */
export function normalizeMobile(input: string): string {
  const digits = input.replace(/[^\d]/g, "");
  if (digits.length < 8 || digits.length > 15) return "";
  return digits;
}

/** Interim line until a dedicated business number exists. Spain mobile 601 334 941. */
const INTERIM_WHATSAPP_E164 = "34601334941";

export function businessWhatsAppNumber(): string {
  const fromEnv = (process.env.NEXT_PUBLIC_WHATSAPP_E164 ?? process.env.WHATSAPP_E164 ?? "").replace(
    /[^\d]/g,
    "",
  );
  return fromEnv || INTERIM_WHATSAPP_E164;
}

/** The new client only says hello. The bot asks the rest. */
export function openingLine(locale: string): string {
  return locale === "es" ? "Hola" : "Hi";
}

export function whatsAppChatUrl(locale: string): string {
  const business = businessWhatsAppNumber();
  const text = encodeURIComponent(openingLine(locale));
  if (!business) return `https://wa.me/?text=${text}`;
  return `https://wa.me/${business}?text=${text}`;
}

export type OnboardingChannel = "whatsapp" | "telegram";

type AnswerKey = "name" | "website" | "offer" | "never" | "email";

export type OnboardingSession = {
  from: string;
  locale: "en" | "es";
  step: number;
  answers: Partial<Record<AnswerKey, string>>;
  done: boolean;
  channel?: OnboardingChannel;
};

type GraphMessage = {
  id?: string;
  from?: string;
  type?: string;
  text?: { body?: string };
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
};

/**
 * Every inbound text in a Cloud API webhook body, oldest first. Meta batches
 * several messages into one delivery, and retries the whole batch when the reply
 * is slow, so each one carries its id and is answered once.
 */
export function inboundMessages(body: unknown): { id: string; from: string; text: string }[] {
  const root = body as {
    entry?: { changes?: { value?: { messages?: GraphMessage[] } }[] }[];
  };
  const messages = (root.entry ?? []).flatMap((entry) =>
    (entry.changes ?? []).flatMap((change) => change.value?.messages ?? []),
  );
  return messages
    .map((message) => ({
      id: message.id ?? "",
      from: message.from ?? "",
      text: (
        message.text?.body ??
        message.button?.text ??
        message.interactive?.button_reply?.title ??
        message.interactive?.list_reply?.title ??
        ""
      ).trim(),
    }))
    .filter((message) => message.from && message.text);
}

/** First inbound text, for callers that only care about one. */
export function inboundText(body: unknown): { from: string; text: string } | null {
  const first = inboundMessages(body)[0];
  return first ? { from: first.from, text: first.text } : null;
}

function leadConfirmation(session: OnboardingSession): { subject: string; text: string } {
  const name = session.answers.name?.trim() || "";
  const website = session.answers.website?.trim() || "";
  const hello = session.locale === "es" ? (name ? `Hola ${name},` : "Hola,") : name ? `Hi ${name},` : "Hi,";
  const privacy =
    session.locale === "es" ? "https://agentkbase.com/es/legal/privacy" : "https://agentkbase.com/legal/privacy";
  if (session.locale === "es") {
    return {
      subject: "Hemos recibido tus datos",
      text: [
        hello,
        "",
        `Hemos recibido tu nombre${website ? `, tu web ${website}` : ""} y este email desde el chat de Agent KBase.`,
        "",
        "Estamos en beta, con los primeros clientes. Te escribiremos pronto. No tienes que hacer nada más.",
        "",
        "Si no nos escribiste, ignora este email. Para pedir que borremos estos datos, escribe a hello@agentkbase.com.",
        "",
        `Privacidad: ${privacy}`,
        "",
        "Agent KBase",
      ].join("\n"),
    };
  }
  return {
    subject: "We received your details",
    text: [
      hello,
      "",
      `We received your name${website ? `, your website ${website}` : ""}, and this email from the Agent KBase chat.`,
      "",
      "We're in beta, onboarding our first customers. We'll write to you soon. You don't need to do anything else.",
      "",
      "If you did not message us, ignore this email. To ask us to delete these details, write to hello@agentkbase.com.",
      "",
      `Privacy: ${privacy}`,
      "",
      "Agent KBase",
    ].join("\n"),
  };
}

async function resendEmail(
  apiKey: string,
  from: string,
  to: string,
  subject: string,
  text: string,
  replyTo?: string,
): Promise<boolean> {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject,
      text,
      ...(replyTo ? { reply_to: replyTo } : {}),
    }),
  }).catch(() => undefined);
  return Boolean(response?.ok);
}

/** Email the operator, and send the person a short confirmation that we received their details. */
export async function notifyOnboardingLead(
  session: OnboardingSession,
  notes?: { summary?: string; said?: string[] },
  which: { owner?: boolean; lead?: boolean } = {},
): Promise<{ owner: boolean; lead: boolean }> {
  const sendOwner = which.owner !== false;
  const sendLead = which.lead !== false;
  const resendKey = process.env.AGENTKBASE_RESEND_API_KEY?.trim() || process.env.RESEND_API_KEY?.trim();
  const notifyTo = process.env.WAITLIST_NOTIFY_EMAIL?.trim() || "hello@agentkbase.com";
  const from = process.env.RESEND_FROM?.trim() || "Agent KBase <notifications@agentkbase.com>";
  if (!resendKey) return { owner: false, lead: false };

  const channel = session.channel ?? "whatsapp";
  const channelName = channel === "telegram" ? "Telegram" : "WhatsApp";
  const contact = channel === "telegram" ? `Telegram id: ${session.from}` : `WhatsApp: +${session.from}`;
  const lines = [
    `${channelName} onboarding finished`,
    "",
    contact,
    `Name: ${session.answers.name ?? ""}`,
    `Website: ${session.answers.website ?? ""}`,
    ...(session.answers.offer ? [`Sells: ${session.answers.offer}`] : []),
    ...(session.answers.never ? [`Never claim: ${session.answers.never}`] : []),
    `Email: ${session.answers.email ?? ""}`,
    ...(notes?.summary ? ["", `Summary: ${notes.summary}`] : []),
    ...(notes?.said?.length ? ["", "They said:", ...notes.said.map((line) => `- ${line}`)] : []),
  ];

  const owner = sendOwner
    ? await resendEmail(
        resendKey,
        from,
        notifyTo,
        `${channelName} lead: ${session.answers.name ?? session.from}`,
        lines.join("\n"),
        session.answers.email,
      )
    : false;

  const leadTo = session.answers.email?.trim() || "";
  const confirmation = leadConfirmation(session);
  const lead =
    sendLead && leadTo
      ? await resendEmail(resendKey, from, leadTo, confirmation.subject, confirmation.text, notifyTo)
      : false;

  return { owner, lead };
}
