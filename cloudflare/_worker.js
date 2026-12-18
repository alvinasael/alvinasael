// Cloudflare Pages advanced mode. Only serve the self-contained songbook.
// Never forward the visitor's query string, headers or cookies to GitHub.
const source = "https://raw.githubusercontent.com/alvinasael/alvinasael/gh-pages/index.html";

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
    try {
      const response = await fetch(source, {
        redirect: "error",
        signal: AbortSignal.timeout(4500),
        cf: { cacheTtl: 0 }
      });
      if (!response.ok) throw new Error("GitHub unavailable");
      html = await response.text();
      if (!html.includes('<script id="data"') || !html.includes("</html>")) {
        throw new Error("Incomplete songbook");
      }
    } catch {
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
