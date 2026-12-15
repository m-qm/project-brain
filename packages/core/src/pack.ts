import { renderTemplate } from "@agentkbase/templates";
import type { BrainInput, PackFile } from "./types.js";
import { isServiceBrain } from "./service-detect.js";
import { slugify } from "./slug.js";

function formatBullets(items: string[]): string {
  return items
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => `* ${s}`)
    .join("\n");
}

function formatOpenQuestions(items: string[]): string {
  const lines = items.map((s) => s.trim()).filter(Boolean);
  if (lines.length === 0) {
    return "* (none yet — add items the agent must not guess)";
  }
  return lines.map((s) => (s.startsWith("[CONFIRM]") ? `* ${s}` : `* [CONFIRM] ${s}`)).join("\n");
}

function missionLine(input: BrainInput): string {
  return (input.projectMission?.trim() || input.projectDescription.trim()).trim();
}

export const STUDIO_OPEN_QUESTIONS = [
  "Which prices can an agent quote, and which need a call first?",
  "Which client names, logos and results can be mentioned in public?",
  "Which promises (deadlines, results, guarantees) must never be made?",
  "Which services do we refuse, and what do we say when asked?",
  "Who approves anything an agent sends in the studio's name?",
];

function studioFile(title: string, intro: string, bullets: string[]): string {
  return `# ${title}\n\n${intro}\n\n## Ground truth\n\n${bullets.map((b) => `* ${b}`).join("\n")}\n`;
}

/** Offers, clients, voice and never-say files for a studio or small consultancy. */
export function studioPackFiles(): PackFile[] {
  return [
    {
      path: "brain/facts/offers.md",
      content: studioFile(
        "Offers and prices",
        "What the studio sells. One offer per bullet: name, what is included, price or range, delivery time. Leave a price out if it is not public.",
        [
          "(edit me) Offer 1: name, what is included, price or \"from X\", delivery time",
          "(edit me) Offer 2: name, what is included, price or \"from X\", delivery time",
        ],
      ),
    },
    {
      path: "brain/facts/clients.md",
      content: studioFile(
        "Clients",
        "Who the studio works for, and which names are public.",
        [
          "(edit me) Ideal client: size, sector, what they need",
          "(edit me) Clients that can be named in public, or \"none yet\"",
        ],
      ),
    },
    {
      path: "brain/facts/voice.md",
      content: studioFile(
        "Brand voice",
        "How the studio writes: language, tone, words it uses.",
        [
          "(edit me) Languages we write in and who we address (tu/usted, you)",
          "(edit me) Tone in one line, plus two words we use and two we avoid",
        ],
      ),
    },
    {
      path: "brain/facts/never-say.md",
      content: studioFile(
        "What we never say",
        "Claims an agent must not make for the studio, even if they sound good.",
        [
          "(edit me) Results or numbers we cannot prove",
          "(edit me) Promises about deadlines or guarantees we do not give",
          "(edit me) Competitors or clients we never mention",
        ],
      ),
    },
  ];
}

export function buildPackFiles(input: BrainInput): PackFile[] {
  const projectSlug = slugify(input.projectName);
  const projectMission = missionLine(input);
  const service = isServiceBrain(input);
  const builtHeading = service ? "How the offer works" : "What we built";

  const vars: Record<string, string> = {
    projectName: input.projectName.trim(),
    projectDescription: input.projectDescription.trim(),
    projectMission,
    projectSlug,
    factBullets: formatBullets(input.factBullets),
    openQuestions: formatOpenQuestions(input.openQuestions),
  };

  const storySlug = slugify(input.storyTitle || "main-system");
  const storyContent = `# ${input.storyTitle.trim() || "Main system"}

## Problem

${input.storyProblem.trim() || "(fill in)"}

## ${builtHeading}

${input.storyBuilt.trim() || "(fill in)"}

## How we know it works

${input.storyProof.trim() || "(fill in)"}
`;

  const studio = input.template === "studio" ? studioPackFiles() : [];
  return [
    ...studio,
    { path: "README.md", content: renderTemplate("README.md", vars) },
    { path: "brain/AGENTS.md", content: renderTemplate("AGENTS.md", vars) },
    { path: "brain/facts/project.md", content: renderTemplate("facts/project.md", vars) },
    { path: "brain/facts/README.md", content: renderTemplate("facts/README.md", vars) },
    { path: "brain/stories/TEMPLATE.md", content: renderTemplate("stories/TEMPLATE.md", vars) },
    { path: `brain/stories/${storySlug}.md`, content: storyContent },
    { path: "brain/open-questions.md", content: renderTemplate("open-questions.md", vars) },
    {
      path: ".cursor/rules/project-brain.mdc",
      content: renderTemplate("cursor-rules/project-brain.mdc", vars),
    },
    {
      path: ".engram/config.example.json",
      content: renderTemplate("engram/config.example.json", vars),
    },
  ];
}
