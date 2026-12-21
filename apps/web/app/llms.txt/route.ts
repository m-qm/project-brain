import { SITE_URL } from "@/lib/site";

export const dynamic = "force-static";

export function GET() {
  const body = [
    "# Agent KBase",
    "",
    "> Agent KBase is an open-source knowledge base for small studios and consultancies. It keeps business context in plain Markdown in your own Git, so agents can use a shared, validated source instead of guessing.",
    "> Agent KBase es una base de conocimiento de código abierto para estudios y consultorías pequeñas. Guarda el contexto del negocio en Markdown dentro de tu propio Git para que los agentes consulten una fuente común y validada, en vez de adivinar.",
    "",
    "## English",
    "",
    "Agent KBase helps a small business prepare and maintain the knowledge its AI agents use. Facts that are not confirmed stay marked [CONFIRM]. The project is open source (MIT) and provides a CLI and a read-only MCP server.",
    "",
    "### Site pages",
    "",
    `- [Home](${SITE_URL}/): Product overview and demo.`,
    `- [Get started](${SITE_URL}/login): Choose how to start using Agent KBase.`,
    `- [Blog](${SITE_URL}/blog): Articles about publishing grounded business content.`,
    `- [GitHub repository](https://github.com/m-qm/project-brain): Source code, CLI, and project documentation.`,
    `- [The Company Brain Kit](${SITE_URL}/kit): An in-progress guide and templates for giving agents business context.`,
    `- [Contact](mailto:hello@agentkbase.com): hello@agentkbase.com`,
    "",
    "## Español",
    "",
    "Agent KBase ayuda a un negocio pequeño a preparar y mantener el conocimiento que usan sus agentes de IA. Los hechos que no están confirmados se quedan marcados como [CONFIRM]. El proyecto es de código abierto (MIT) e incluye una CLI y un servidor MCP de solo lectura.",
    "",
    "### Páginas del sitio",
    "",
    `- [Inicio](${SITE_URL}/es): Presentación del producto y demo.`,
    `- [Empezar](${SITE_URL}/es/login): Elige cómo empezar a usar Agent KBase.`,
    `- [Blog](${SITE_URL}/es/blog): Artículos sobre contenido de negocio basado en fuentes.`,
    `- [Repositorio de GitHub](https://github.com/m-qm/project-brain): Código fuente, CLI y documentación del proyecto.`,
    `- [Contacto](mailto:hello@agentkbase.com): hello@agentkbase.com`,
    "",
  ].join("\n");

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
