export type BrainInput = {
  projectName: string;
  /** Short mission for agents (optional; falls back to projectDescription in export). */
  projectMission?: string;
  projectDescription: string;
  factBullets: string[];
  storyTitle: string;
  storyProblem: string;
  storyBuilt: string;
  storyProof: string;
  openQuestions: string[];
  /** Starter layout. `studio` adds offers, clients, voice and never-say files. Default: software. */
  template?: "studio" | "software";
};

export type PackFile = {
  path: string;
  content: string;
};

export type ValidationIssue = {
  level: "error" | "warn";
  message: string;
};

export type ValidationStatus = "failed" | "draft" | "ready";

export type ValidationResult = {
  /** True only when status is "ready": no errors and no open [CONFIRM] items. */
  ok: boolean;
  issues: ValidationIssue[];
  /** Disk validation only. failed = errors, draft = valid but N open questions, ready = nothing open. */
  status?: ValidationStatus;
  /** Disk validation only: unresolved [CONFIRM] items. */
  openQuestions?: number;
};
