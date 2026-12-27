import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { SiteNav } from "../../components/SiteNav";
import { KitWaitlistForm } from "./KitWaitlistForm";

const KIT_URL = "https://thecompanybrain.gumroad.com/l/bmjkbw";

export const metadata: Metadata = {
  title: "The Company Brain Kit | Agent KBase",
  description:
    "A guide and templates so your AI agents stop guessing about your business: AGENTS.md, one folder of plain text in your git, and a two week rollout.",
};

const COPY = {
  en: {
    h1: "The Company Brain Kit: a guide and templates so your AI agents stop guessing.",
    lead: "Your agents start every session cold. They don't know your prices, your clients or what you decided last week, so they fill the gaps themselves. The kit puts what your team knows in one folder of plain text in your own git, and every agent reads it before it answers.",
    whatTitle: "What you get",
    items: [
      "The guide: 74 pages in ten chapters, PDF. From your first AGENTS.md to a two week rollout with five people.",
      "The templates: 15 files to copy. Three versions of AGENTS.md, the folder with a filled example, a rule for Cursor, the setup for Claude and a script that scores your setup in one command.",
      "The checks and the plan: ten checks to paste into a pull request, a two week rollout and a one hour version to try it on a single task first.",
    ],
    cta: "Get the kit for 19 USD",
    ctaNote: "You pay on Gumroad. The PDF and the templates arrive right away. The kit is in English.",
    updatesLine: "The kit changes as I use it. Leave your email and I'll tell you when there's something new.",
    checklistBefore: "Not ready to buy? The ",
    checklistLink: "one page AGENTS.md checklist",
    checklistAfter: " is free.",
    footer: "Written by Mireia Querol, a software engineer. hello@agentkbase.com",
  },
  es: {
    h1: "The Company Brain Kit: una guía y unas plantillas para que tus agentes de IA dejen de inventar sobre tu negocio.",
    lead: "Tus agentes empiezan cada sesión en frío. No saben tus precios, tus clientes ni lo que decidiste la semana pasada, así que rellenan los huecos por su cuenta. El kit mete lo que sabe tu equipo en una carpeta de texto normal en tu propio git, y todos los agentes la leen antes de contestar.",
    whatTitle: "Qué incluye",
    items: [
      "La guía: 74 páginas en diez capítulos, en PDF. Desde tu primer AGENTS.md hasta un despliegue de dos semanas con cinco personas.",
      "Las plantillas: 15 archivos para copiar. Tres versiones de AGENTS.md, la carpeta con un ejemplo relleno, una regla para Cursor, la configuración para Claude y un script que puntúa tu montaje en un comando.",
      "Los controles y el plan: diez controles para pegar en un pull request, un plan de dos semanas y una versión de una hora para probarlo antes en una sola tarea.",
    ],
    cta: "Consigue el kit por 19 USD",
    ctaNote: "El pago se hace en Gumroad. Recibes el PDF y las plantillas al momento. El kit está en inglés.",
    updatesLine: "El kit cambia según lo voy usando. Déjame tu email y te aviso cuando haya algo nuevo.",
    checklistBefore: "¿Aún no lo tienes claro? La ",
    checklistLink: "checklist de una página para AGENTS.md",
    checklistAfter: " es gratis.",
    footer: "Escrito por Mireia Querol, ingeniera de software. hello@agentkbase.com",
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
          <h1 className="learn-title">{c.h1}</h1>
          <p className="learn-lead">{c.lead}</p>
        </div>
      </header>
      <main className="learn-main container">
        <section className="company-brain-card">
          <h2 className="company-brain-card-title">{c.whatTitle}</h2>
          <ul className="company-brain-list">
            {c.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p>
            <strong>19 USD</strong>
          </p>
          <div className="btn-row">
            <a className="btn" href={KIT_URL} target="_blank" rel="noopener noreferrer">
              {c.cta}
            </a>
          </div>
          <p className="field-hint">{c.ctaNote}</p>
        </section>
        <section className="company-brain-card">
          <p>{c.updatesLine}</p>
          <KitWaitlistForm source="kit" locale={locale} />
          <p>
            {c.checklistBefore}
            <a href={`${prefix}/kit/checklist`}>{c.checklistLink}</a>
            {c.checklistAfter}
          </p>
        </section>
        <p className="field-hint">{c.footer}</p>
      </main>
    </div>
  );
}
