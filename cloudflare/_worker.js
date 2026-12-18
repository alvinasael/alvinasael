// Cloudflare Pages advanced mode. Only serve the self-contained songbook.
// Never forward the visitor's query string, headers or cookies to GitHub.
const sources = [
  "https://alvinasael.github.io/alvinasael/",
  "https://raw.githubusercontent.com/alvinasael/alvinasael/gh-pages/index.html"
];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/" && url.pathname !== "/index.html") {
      return new Response("Not found", { status: 404 });
    }
    if (!["GET", "HEAD"].includes(request.method)) {
      return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
    }

    let html;
    let version = "github";
    for (const source of sources) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);
      try {
        const response = await fetch(source, {
          headers: { "User-Agent": "Parrandas-Borinquen/1.0" },
          signal: controller.signal
        });
        if (!response.ok) continue;
        const page = await response.text();
        if (page.includes('<script id="data"') && page.includes('id="bombData"') && page.includes("</html>")) {
          html = page;
          break;
        }
      } catch {
        // Try the next source.
      } finally {
        clearTimeout(timeout);
      }
    }
    if (!html) {
      // The archive includes a working copy for GitHub outages.
      version = "backup";
      const backup = await env.ASSETS.fetch(new URL("/", url).href);
      if (!backup.ok) return backup;
      html = await backup.text();
    }

    return new Response(request.method === "HEAD" ? null : html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Songbook-Source": version
      }
    });
  }
};
