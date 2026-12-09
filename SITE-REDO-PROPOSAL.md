# Website redo: from a developer library to a Telegram assistant

Status: proposal. Nothing here is implemented, merged or deployed. This document exists so the direction, the structure and the copy can be approved before a second pull request touches the site.

## Why

The live homepage sells the engine: "The knowledge base your AI agents read before they speak for you", plain markdown in your git, a CLI and a read-only MCP. That is the right page for a developer who already wants a knowledge base. The buyer we are aiming at now does not know what an MCP is, does not have a repository, and will never open a terminal.

The pivot: the brain stays the engine, and the face becomes a chat. One assistant in Telegram that learns the business in a conversation, then answers and writes from what it learned. The open source core does not go away; it moves from the front door to a section further down.

## The line the page has to land

**Your business, in a Telegram chat.** You talk to it for ten minutes, it learns what you sell and what you never want said, and from then on it answers your customers and writes your posts from that same base.

Everything else on the page supports that sentence or gets cut.

## New homepage structure

| # | Section | Job |
|---|---------|-----|
| 1 | Hero | The promise in one line, one button, the Telegram link |
| 2 | What it does | Three concrete jobs, no abstractions |
| 3 | A real conversation | Show the product as a chat, not a screenshot of a dashboard |
| 4 | How it starts | Three steps, ten minutes |
| 5 | Who it is for | The reader recognises themselves |
| 6 | Pricing | Three plans, no "contact us" |
| 7 | For developers | The current story, one strip, links out |
| 8 | Footer | Unchanged |

Nav becomes: Product · Pricing · Developers · Log in (plus the EN/ES switch).

## Copy, section by section

### 1. Hero

EN
- H1: **Your business, in a Telegram chat.**
- Lead: You talk to it for ten minutes. It learns what you sell, who you sell it to, and what you never want said. Then it answers your customers, drafts your posts, and keeps what it knows in files you own.
- Button: **Open the bot on Telegram**
- Under the button: No install, no dashboard. Beta: the first ten businesses.

ES
- H1: **Tu negocio, en un chat de Telegram.**
- Lead: Hablas con él diez minutos. Aprende qué vendes, a quién y qué no quieres que se diga nunca. Después contesta a tus clientes, redacta tus publicaciones y guarda lo que sabe en archivos que son tuyos.
- Botón: **Abrir el bot en Telegram**
- Bajo el botón: Sin instalar nada, sin panel. Beta: los primeros diez negocios.

### 2. What it does

EN
- **It learns your business, once.** A short interview in the chat: what you sell, what it costs, who you turn down, how you talk. Anything you have not confirmed stays marked, and the assistant asks you instead of inventing it.
- **It answers, you send.** Forward a customer's message. It drafts the reply from your own facts, in your tone, and you decide whether it goes out.
- **It writes from the same base.** A post, a reply to a review, an answer for your site. Every draft is checked against what you confirmed before you see it.

ES
- **Aprende tu negocio, una vez.** Una entrevista corta en el chat: qué vendes, cuánto cuesta, a quién dices que no, cómo hablas. Lo que no has confirmado queda marcado, y el asistente te pregunta en vez de inventarlo.
- **Contesta él, envías tú.** Reenvíale el mensaje de un cliente. Redacta la respuesta con tus datos y tu tono, y tú decides si sale.
- **Escribe desde la misma base.** Un post, una respuesta a una reseña, un texto para tu web. Todo borrador se comprueba contra lo que confirmaste antes de que lo veas.

### 3. A real conversation

A short transcript in chat bubbles, four or five turns, showing the bot asking about the business and then answering a customer question from what it learned. Use a real capture from the bot before publishing; an invented conversation is the one thing this section cannot afford.

### 4. How it starts

EN
1. You open the bot and say hello.
2. Ten minutes of questions: what you sell, who for, what must never be said.
3. You correct what does not sound like you. From there the assistant works.

ES
1. Abres el bot y le dices hola.
2. Diez minutos de preguntas: qué vendes, para quién, qué no se puede decir.
3. Corriges lo que no suena a ti. A partir de ahí, el asistente trabaja.

### 5. Who it is for

EN: For people who sell and have no marketing team: small studios, one-person consultancies, clinics, agencies, trainers, shops that talk to their customers directly.
ES: Para quien vende y no tiene equipo de marketing: estudios pequeños, consultorías de una persona, clínicas, agencias, formadores, tiendas que hablan con sus clientes directamente.

### 6. Pricing

Three plans, priced on the pricing proposal. Card copy:

- **Founders, 39 EUR/month.** The first ten businesses. Everything in Solo, and a testimonial in exchange. Limited spots.
- **Solo, 59 EUR/month.** One business, one Telegram bot, 500 assistant replies a month, your base exportable at any time.
- **Studio, 129 EUR/month.** Up to three businesses or locations, 2,000 replies, the monthly content drafts, priority.

Footnote: Prices without VAT. Setup from 290 EUR once, or included when you pay for a year. Cancel any month.

### 7. For developers

EN: **The engine is open.** The same base the bot reads is plain markdown in your repository, with a CLI and a read-only MCP for your own agents. MIT.
ES: **El motor es abierto.** La misma base que lee el bot es markdown en tu repositorio, con una CLI y un MCP de solo lectura para tus agentes. MIT.

Links: GitHub, docs, the wizard.

### Meta

- EN title: Agent KBase · Your business, in a Telegram chat
- EN description: An assistant in Telegram that learns your business in one conversation, then answers your customers and drafts your posts from what you confirmed.
- ES title: Agent KBase · Tu negocio, en un chat de Telegram
- ES description: Un asistente en Telegram que aprende tu negocio en una conversación y después contesta a tus clientes y redacta tus publicaciones con lo que has confirmado.

## What changes in the repo

- `apps/web/messages/en.json` and `es.json`: a new `home` copy and a new `pricing` namespace. Keep the old keys until the redo ships, so nothing else breaks.
- `apps/web/app/[locale]/page.tsx`: hero plus the seven sections.
- `apps/web/app/[locale]/pricing/page.tsx`: new route, added to `sitemap.ts` and the locale routing.
- `apps/web/app/components/SiteNav.tsx`: Product, Pricing, Developers, Log in.
- `apps/web/app/components/GetStarted.tsx`: already renders the Telegram QR and the `t.me` link; it goes back into the hero.
- Untouched: `/kit`, `/learn`, `/blog`, `/wizard`, `/check`, legal pages.

## Two ways to ship it

**A. Now, honestly.** Publish the hero, "who it is for", pricing and the developers strip, with the bot labelled beta and the waiting list for the rest. The page does not promise a job the bot cannot do yet.
**B. With the MVP.** Publish the whole page once the assistant can actually hold the interview and answer a forwarded customer message.

Recommendation: A now, B as the follow-up, because the page is what the first ten conversations point at.

## Open decisions

1. Beta with ten spots, or a plain waiting list?
2. Publish the prices, or "from 59 EUR" until the first paying customer?
3. WhatsApp: mentioned as "coming" or left out until Meta's per-message fees and the business verification are solved?
4. The current demo video is developer-facing. Keep it in the developers strip, or replace it with a capture of the chat?
5. The bot's display name and handle on Telegram.

## Appendix: how a non-technical owner gets documents in, and how the bot reads them

This answers the two questions asked while this proposal was being written: where does the material come from, and what is there beyond chunking and vectors.

### Three doors, no dashboard

1. **Send it in the chat.** A PDF, a photo of a printed price list, a Word file. Telegram's Bot API lets a bot download files up to 20 MB (`core.telegram.org/bots/api/methods/getfile`), which covers a price list, a dossier or a deck. The bot answers with what it read and what it extracted, and the owner corrects it in the same chat.
2. **Forward an email.** One address per business. The owner forwards the supplier's email or the thread with the prices, and the summary shows up in the chat for confirmation.
3. **Paste a link.** A Google Drive file, a Docs page or a folder with read permission. Read once, stored as markdown, the link is not kept open.

Nothing in the V1 needs a file manager, a folder tree or an upload form.

### The reading layer (IDP)

Convert before extracting: PDF to markdown with tables, headings and reading order. LlamaParse, Mistral OCR and Reducto sit between roughly 2 and 10 EUR per 1,000 pages at December 2026 list rates (comparisons: `llms.blog/posts/document-ai-apis-in-2026-...`, `pdfparse.ai/pdf-parsing-api-pricing-comparison`). For a business with 60 pages that is cents. Building that converter in-house is not worth it.

The extraction step writes facts, not chunks: each fact carries its source page and quote, and anything uncertain stays `[CONFIRM]`. That provenance is what makes the no-invention rule checkable instead of a promise.

### Retrieval, in the order to try it

1. **Whole brain in the prompt** when it fits. A small business brain is 10 to 60 pages. Caveat, well documented: accuracy falls as input grows (13.9 to 85% up to 30,000 tokens in a 2025 Illinois/Amazon study; NoLiMa at 32k; Chroma's July 2025 report across 18 models, all summarised in Perplexity's AI memory guide).
2. **Hybrid keyword search** over the markdown (grep plus BM25, already in PR 26).
3. **Agentic retrieval**: the agent decides which file to open and whether to search again. Anthropic moved Claude Code this way.
4. **Vectors**: last, above a few hundred pages, and retrieving whole documents rather than chunks.
5. **Knowledge graph**: out of the V1. On small corpora the published comparisons show little gain over whole-corpus prompting (`kirstywilliams.co.uk` graph vs hybrid on 48 books; a 12-document regulatory corpus study where graph retrieval did not beat whole-corpus prompting).

Decide with a golden set: 20 real questions per business, same prompt, three configurations, then pick.

### What Perplexity's memory guide changes

- Memory lives outside the model and is re-inserted as text each turn. That is already the brain's design; say it that way on the site.
- Three kinds: semantic (what the business is, the brain), episodic (what happened in the chat), procedural (how the bot behaves). The brain covers the first; the second is how the bot learns from the owner's corrections.
- Two failure modes worth designing against: misapplied memory (median 53% failure across 18 models in a 2026 study) and stale memory (a price that changed and the bot keeps quoting). Both are answered by dating every fact and asking for confirmation, which is what `[CONFIRM]` already does.
