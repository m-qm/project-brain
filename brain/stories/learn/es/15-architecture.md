<!-- SYNCED from apps/web/public — run: node scripts/sync-learn-stories.mjs -->
<!-- Not ground truth. Distill claims into brain/facts/ before agents state them as fact. -->

# Cómo está montado Agent KBase

Una sola imagen del repositorio entero: de dónde sale un brain, qué lo lee y qué corre en cada sitio.

El diagrama refleja el commit `5b0373d`. Si el código se mueve, refréscalo (última sección) y actualiza el commit aquí, para que la página no describa una versión que ya no existe.

![Arquitectura de Agent KBase: el wizard web, el CLI y los dos servidores MCP sobre @agentkbase/core, con brain/ en git debajo](/learn/assets/architecture-5b0373d.svg)

[Abre la versión interactiva](https://agentkbase-arquitectura.vercel.app): zoom, cambio de tema y recorrido por un camino cada vez.

## Dos puertas

El wizard de [agentkbase.com](https://agentkbase.com) hace unas cuantas preguntas, monta el brain en el navegador y devuelve `brain.zip`. Sus rutas de servidor validan el brain, devuelven el brief, extraen campos de una página pública y sugieren respuestas para las preguntas abiertas.

El camino del desarrollador no sale de la máquina: el CLI `brain` para setup, validación y brief, y `@agentkbase/mcp` por stdio para el editor, con siete herramientas de solo lectura: brief, validate, list, read, search, eval, open questions.

Los dos se apoyan en la misma librería, `@agentkbase/core`: lee el brain, lo valida, arma el brief con tope de tokens, busca claims, evalúa un borrador y empaqueta el resultado.

## El brain es el producto

`brain/` es markdown en tu git: facts, stories, open questions. Lo que no está confirmado va marcado `[CONFIRM]` y el agente pregunta en vez de inventar. Git sigue siendo la vía de escritura; ninguna herramienta MCP escribe en `brain/`.

## El MCP remoto no es tu git

`/mcp` en la web sirve un segundo MCP por HTTP con clave Bearer. Escanea la web pública de un negocio, devuelve el pack de lo que puede afirmar y revisa un borrador antes de publicar. Trabaja sobre perfiles alojados: archivos JSON en el disco del servidor. En Vercel ese disco es efímero, así que un perfil alojado es una copia de trabajo, no un almacén. La salida es el wizard, hacia archivos que son tuyos.

## Los chats

El bot de Telegram responde desde un snapshot del company brain metido en el build y luego califica al lead. Llama a Anthropic y cae a OpenAI si solo está esa clave.

WhatsApp sigue siendo un formulario de cinco campos (nombre, web, oferta, lo que nunca dirías, email), no un agente. La conversación libre es el siguiente paso, no algo ya publicado.

## Dónde corre

La web, las rutas de API, los dos webhooks y el MCP remoto son un solo despliegue de Next.js en Vercel. El CLI, el MCP local y `brain/` viven en la máquina del usuario.

Solo URLs públicas: el extractor rechaza lo que no sea http(s) o lo que resuelva a un rango privado.

## Qué deja fuera el diagrama

La cola de aprobación del CLI y su puente de Telegram, los datasets de eval y de comportamiento, la waitlist y el pipeline de los guías. Las sesiones de chat en `/tmp` aparecen en las tarjetas, no como nodos.

## Refrescar el diagrama

El candidato que está junto a la imagen (`architecture-5b0373d.json`) es la fuente del dibujo. Con la skill [archify](https://github.com/tt-a1i/archify) instalada:

```bash
# apunta antes meta.repository.revision al commit nuevo
node bin/archify.mjs finalize architecture apps/web/public/learn/assets/architecture-5b0373d.json /tmp/architecture.html --repo-root . --quality showcase
node bin/archify.mjs export-svg.mjs /tmp/architecture.html apps/web/public/learn/assets/architecture-<commit-nuevo>.svg light
```

Después renombra el candidato y actualiza el commit de esta página y la ruta de la imagen.
