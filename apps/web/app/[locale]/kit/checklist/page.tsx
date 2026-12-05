import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { SiteNav } from "../../../components/SiteNav";

export const metadata: Metadata = {
  title: "AGENTS.md checklist: 10 checks | Agent KBase",
  description: "Ten checks to run on your AGENTS.md before you blame the model.",
};

const CHECKS = [
  "Commands first: install, build, test, lint, with exact flags. If the agent can't run it, it will guess.",
  "Name the stack and versions the agent must assume (package manager, framework, runtime).",
  "Say where logic lives and where it must not (for example, not in route handlers). One line per rule.",
  "List off-limits files and folders: generated code, migrations, secrets.",
  "\"Reuse before you write.\" Tell the agent where existing helpers and components live, and to search them first.",
  "Ask for a plan before code on anything beyond a small change, and keep subtasks small enough to review.",
  "Write rules from real failures. Each time the agent over-engineers, add one line. Delete lines that never matter.",
  "Mark what is unconfirmed, so the agent asks a person instead of treating a guess as true.",
  "Keep it short. Move detail to linked docs.",
  "Test it: give the agent three real tasks, check whether it follows the file, and re-run after each edit.",
];

export default async function ChecklistPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <div className="page-shell">
      <SiteNav />
      <header className="learn-hero">
        <div className="container learn-hero-inner">
          <p className="learn-eyebrow">Free checklist</p>
          <h1 className="learn-title">AGENTS.md checklist: 10 checks</h1>
          <p className="learn-lead">From daily work with coding agents. Run this on your AGENTS.md before you blame the model.</p>
        </div>
      </header>
      <main className="learn-main container">
        <ol className="company-brain-list">
          {CHECKS.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ol>
        <p className="learn-lead">
          Made by Mireia Querol, builder of agentkbase (open source, agentkbase.com). Kit waitlist:{" "}
          <a href="/kit">agentkbase.com/kit</a>
        </p>
      </main>
    </div>
  );
}
