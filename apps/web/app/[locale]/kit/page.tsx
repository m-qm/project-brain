import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { SiteNav } from "../../components/SiteNav";
import { KitWaitlistForm } from "./KitWaitlistForm";

const KIT_URL = "https://thecompanybrain.gumroad.com/l/bmjkbw";

export const metadata: Metadata = {
  title: "The Company Brain Kit | Agent KBase",
  description:
    "A practical guide and templates for giving AI agents the context your team already has: AGENTS.md, a company brain in git, and a rollout plan.",
};

const COPY = {
  en: {
    eyebrow: "Available now",
    lead: "The guide and the templates that give your AI agents the context your team already has: plain markdown, in your own git.",
    p1: "Your agents don't fail because the model is weak. They fail because they start every session cold. They don't know your conventions, so they over-engineer, rewrite what already exists, or pick the wrong tool.",
    p2: "I'm Mireia, a software engineer. I build with AI agents every day: spec first, plan mode, small subtasks, and I read every diff. When an agent over-engineered instead of reusing what we had, the fix wasn't a better prompt. It was better docs in AGENTS.md.",
    p3: "That's why I built agentkbase, an open-source knowledge layer for agents: markdown in your git, read-only MCP access, and a [CONFIRM] marker for anything a human hasn't verified, so the agent asks instead of guessing.",
    whatTitle: "What you get",
    items: [
      "The book: 74 pages, ten chapters, PDF. From your first AGENTS.md to a two week rollout with five people.",
      "The templates: 15 files. Three AGENTS.md versions, the brain folder with a filled example, a Cursor rule, two MCP configs, and a script that scores your setup in one command.",
      "The ten checks, ready to paste as a pull request checklist.",
      "A two week rollout plan, and a one hour version to try it on a single task first.",
    ],
    priceBefore: "The kit is ",
    priceAfter: ".",
    cta: "Get the kit for 19 USD",
    ctaNote: "You pay on Gumroad, in US dollars. The PDF and the templates arrive right away. The kit is in English.",
    updatesTitle: "Kit updates",
    updatesLine: "The kit changes as I use it. If you want an email when there is something new, leave your address.",
    checklistLine: "Want to try something before you buy? The one page AGENTS.md checklist is free:",
    checklistLink: "AGENTS.md checklist",
    footer: "By Mireia Querol. Contact: hello@agentkbase.com",
  },
  es: {
    eyebrow: "Ya a la venta",
    lead: "La guía y las plantillas para dar a tus agentes de IA el contexto que tu equipo ya tiene: markdown normal, en tu propio git.",
    p1: "Tus agentes no fallan porque el modelo sea flojo. Fallan porque empiezan cada sesión en frío. No conocen vuestras costumbres, así que se complican de más, reescriben lo que ya existía o eligen la herramienta equivocada.",
    p2: "Soy Mireia, ingeniera de software. Trabajo con agentes de IA todos los días: primero la especificación, modo plan, tareas pequeñas, y leo cada cambio. Cuando un agente se complicaba en vez de reutilizar lo que ya teníamos, la solución no era un prompt mejor. Era mejor documentación en AGENTS.md.",
    p3: "Por eso construí agentkbase, una capa de conocimiento de código abierto para agentes: markdown en tu git, acceso de solo lectura por MCP y una marca [CONFIRM] en todo lo que una persona no ha confirmado, para que el agente pregunte en vez de inventar.",
    whatTitle: "Qué incluye",
    items: [
      "El libro: 74 páginas, diez capítulos, en PDF. Desde tu primer AGENTS.md hasta un despliegue de dos semanas con cinco personas.",
      "Las plantillas: 15 archivos. Tres versiones de AGENTS.md, la carpeta del cerebro con un ejemplo relleno, una regla para Cursor, dos configuraciones de MCP y un script que puntúa tu montaje en un comando.",
      "Los diez controles, listos para pegar como checklist de pull request.",
      "Un plan de dos semanas, y una versión de una hora para probarlo antes en una sola tarea.",
    ],
    priceBefore: "El kit cuesta ",
    priceAfter: ".",
    cta: "Consigue el kit por 19 USD",
    ctaNote: "El pago se hace en Gumroad, en dólares. Recibes el PDF y las plantillas al momento. El kit está en inglés.",
    updatesTitle: "Novedades del kit",
    updatesLine: "El kit cambia según lo voy usando. Si quieres que te avise cuando haya algo nuevo, deja tu email.",
    checklistLine: "¿Prefieres probar algo antes de comprar? La checklist de una página para AGENTS.md es gratis:",
    checklistLink: "checklist de AGENTS.md",
    footer: "Por Mireia Querol. Contacto: hello@agentkbase.com",
  },
};

export default async function KitPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const c = locale === "es" ? COPY.es : COPY.en;
  const prefix = locale === "es" ? "/es" : "";

  return (
    <div className="page-shell">
      <SiteNav />
      <header className="learn-hero">
        <div className="container learn-hero-inner">
          <p className="learn-eyebrow">{c.eyebrow}</p>
          <h1 className="learn-title">The Company Brain Kit</h1>
          <p className="learn-lead">{c.lead}</p>
        </div>
      </header>
      <main className="learn-main container">
        <section className="company-brain-card">
          <p>{c.p1}</p>
          <p>{c.p2}</p>
          <p>{c.p3}</p>
        </section>
        <section className="company-brain-card">
          <h2 className="company-brain-card-title">{c.whatTitle}</h2>
          <ul className="company-brain-list">
            {c.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p>
            {c.priceBefore}
            <strong>19 USD</strong>
            {c.priceAfter}
          </p>
          <div className="btn-row">
            <a className="btn" href={KIT_URL} target="_blank" rel="noopener noreferrer">
              {c.cta}
            </a>
          </div>
          <p className="field-hint">{c.ctaNote}</p>
        </section>
        <section className="company-brain-card">
          <h2 className="company-brain-card-title">{c.updatesTitle}</h2>
          <p>{c.updatesLine}</p>
          <KitWaitlistForm source="kit" locale={locale} />
          <p>
            {c.checklistLine} <a href={`${prefix}/kit/checklist`}>{c.checklistLink}</a>
          </p>
        </section>
        <p className="learn-lead">{c.footer}</p>
      </main>
    </div>
  );
}
