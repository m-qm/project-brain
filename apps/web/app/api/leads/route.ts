import { leadIndex, leadStoreConfigured, readLead, type LeadRecord } from "@/lib/lead-store";

export const dynamic = "force-dynamic";

function authorized(request: Request): boolean {
  const expected = process.env.LEADS_ADMIN_KEY?.trim();
  if (!expected) return false;
  const given = new URL(request.url).searchParams.get("clave") ?? "";
  return given === expected;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function contact(lead: LeadRecord): string {
  return [lead.email, lead.phone].filter(Boolean).join(" · ");
}

function csv(leads: LeadRecord[]): string {
  const header = [
    "fecha",
    "canal",
    "id",
    "usuario",
    "perfil",
    "nombre",
    "empresa",
    "web",
    "email",
    "telefono",
    "estado",
    "primerMensaje",
    "investigacion",
  ];
  const rows = leads.map((lead) =>
    [
      lead.firstSeenAt ?? "",
      lead.channel ?? "",
      lead.channelUserId ?? "",
      lead.username ? `@${lead.username}` : "",
      lead.profileName ?? "",
      lead.name ?? "",
      lead.company ?? "",
      lead.website ?? "",
      lead.email ?? "",
      lead.phone ?? "",
      lead.status ?? "",
      lead.firstMessage ?? "",
      lead.research?.estado ?? "",
    ].map((value) => csvCell(String(value))),
  );
  return [header.map(csvCell).join(","), ...rows.map((row) => row.join(","))].join("\n");
}

function html(leads: LeadRecord[], url: URL): string {
  const clave = escapeHtml(url.searchParams.get("clave") ?? "");
  const jsonHref = `?clave=${clave}&formato=json`;
  const csvHref = `?clave=${clave}&formato=csv`;
  const rows = leads
    .map((lead) => {
      const when = (lead.firstSeenAt ?? "").replace("T", " ").slice(0, 16);
      const said = (lead.transcript ?? [])
        .filter((entry) => entry.who === "lead")
        .map((entry) => escapeHtml(entry.text))
        .join("<br>");
      return `<tr>
  <td>${escapeHtml(when)}</td>
  <td>${escapeHtml(lead.channel ?? "")}</td>
  <td>${escapeHtml(lead.username ? `@${lead.username}` : lead.channelUserId ?? "")}</td>
  <td>${escapeHtml(lead.name ?? lead.profileName ?? "")}</td>
  <td>${escapeHtml(lead.company ?? "")}${lead.companySource === "deducida" ? " <em>(deducida)</em>" : ""}</td>
  <td>${lead.website ? `<a href="${escapeHtml(lead.websiteNormalized || lead.website)}" rel="noreferrer nofollow">${escapeHtml(lead.website)}</a>` : ""}</td>
  <td>${escapeHtml(contact(lead))}</td>
  <td>${escapeHtml(lead.status ?? "")}</td>
  <td>${escapeHtml(lead.research?.estado ?? "")}</td>
  <td class="said">${said}</td>
</tr>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="robots" content="noindex, nofollow">
<title>Leads · Agent KBase</title>
<style>
body{font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;margin:2rem;color:#2c2420}
h1{font-size:1.4rem;margin:0 0 .3rem}
p.count{color:#6b625c;margin:0 0 1.5rem}
table{border-collapse:collapse;width:100%}
th,td{text-align:left;padding:.5rem .6rem;border-bottom:1px solid #e6e0da;vertical-align:top}
th{font-size:.78rem;text-transform:uppercase;letter-spacing:.04em;color:#6b625c}
td.said{max-width:34rem;color:#4a423d}
a{color:#2c2420}
</style>
</head>
<body>
<h1>Leads</h1>
<p class="count">${leads.length} ${leads.length === 1 ? "lead" : "leads"} · más nuevo primero · <a href="${jsonHref}">json</a> · <a href="${csvHref}">csv</a></p>
<table>
<thead><tr><th>Fecha</th><th>Canal</th><th>Id</th><th>Nombre</th><th>Empresa</th><th>Web</th><th>Contacto</th><th>Estado</th><th>Investigación</th><th>Qué dijo</th></tr></thead>
<tbody>
${rows || '<tr><td colspan="10">Todavía no hay leads.</td></tr>'}
</tbody>
</table>
</body>
</html>`;
}

export async function GET(request: Request) {
  if (!authorized(request)) return new Response("forbidden", { status: 403 });
  if (!leadStoreConfigured()) {
    return new Response("lead store not configured", { status: 503 });
  }

  const url = new URL(request.url);
  const format = url.searchParams.get("formato") ?? "html";
  const ids = await leadIndex(500);
  const leads = (await Promise.all(ids.map((id) => readLead(id).catch(() => null)))).filter(
    (lead): lead is LeadRecord => Boolean(lead),
  );

  if (format === "json") {
    return Response.json({ count: leads.length, leads });
  }

  if (format === "csv") {
    return new Response(csv(leads), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="leads.csv"',
        "cache-control": "no-store",
      },
    });
  }

  return new Response(html(leads, url), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}
