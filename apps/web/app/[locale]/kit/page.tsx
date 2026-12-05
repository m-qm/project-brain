import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { SiteNav } from "../../components/SiteNav";
import { KitWaitlistForm } from "./KitWaitlistForm";

export const metadata: Metadata = {
  title: "The Company Brain Kit | Agent KBase",
  description:
    "A practical guide and templates for giving AI agents the context your team already has: AGENTS.md, a company brain in git, and a rollout plan.",
};

export default async function KitPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  return (
    <div className="page-shell">
      <SiteNav />
      <header className="learn-hero">
        <div className="container learn-hero-inner">
          <p className="learn-eyebrow">In progress</p>
          <h1 className="learn-title">The Company Brain Kit</h1>
          <p className="learn-lead">
            How to give your AI agents the context your team already has, in plain markdown, in your own git.
          </p>
        </div>
      </header>
      <main className="learn-main container">
        <section className="company-brain-card">
          <p>
            Your agents don&apos;t fail because the model is weak. They fail because they start every session cold. They
            don&apos;t know your conventions, so they over-engineer, rewrite what already exists, or pick the wrong tool.
          </p>
          <p>
            I&apos;m Mireia, a software engineer. I build with AI agents every day: spec first, plan mode, small subtasks,
            and I read every diff. When an agent over-engineered instead of reusing what we had, the fix wasn&apos;t a
            better prompt. It was better docs in AGENTS.md.
          </p>
          <p>
            That&apos;s why I built agentkbase, an open-source knowledge layer for agents: markdown in your git, read-only
            MCP access, and a [CONFIRM] marker for anything a human hasn&apos;t verified, so the agent asks instead of
            guessing.
          </p>
        </section>
        <section className="company-brain-card">
          <h2 className="company-brain-card-title">The Kit (in progress)</h2>
          <ul className="company-brain-list">
            <li>A practical guide on writing AGENTS.md / CLAUDE.md that agents follow</li>
            <li>
              Templates: AGENTS.md variants, brain folder structure, MCP config, a starter test set
            </li>
            <li>A 2-week rollout plan for a team of 5-10</li>
          </ul>
          <p>
            Early-bird price for the list: <strong>19 USD</strong>. Planned price: <strong>29 USD</strong>. Nothing is on
            sale yet and no payment is taken on this page.
          </p>
          <KitWaitlistForm source="kit" />
          <p>
            Want the free one-page <a href="/kit/checklist">AGENTS.md checklist</a> now? It is public.
          </p>
        </section>
        <p className="learn-lead">By Mireia Querol. Contact: hello@agentkbase.com</p>
      </main>
    </div>
  );
}
