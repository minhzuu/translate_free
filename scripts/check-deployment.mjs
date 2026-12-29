/** Read-only HTTP checks. No uploads, AI calls or provider credentials. */
const input = process.argv[2];
let origin;
try {
  const url = new URL(input);
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash
    || (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))) throw new Error();
  origin = url.origin;
} catch {
  console.error("Usage: npm run check:deployment -- https://your-site.vercel.app");
  process.exit(1);
}
try {
  for (const pathname of ["/", "/api/health"]) {
    const response = await fetch(`${origin}${pathname}`, { redirect: "error", signal: AbortSignal.timeout(15000), cache: "no-store" });
    const checks = {
      status: response.status === 200,
      contentType: Boolean(response.headers.get("content-type")?.includes(pathname === "/" ? "text/html" : "application/json")),
      nosniff: response.headers.get("x-content-type-options") === "nosniff",
      frameDenied: response.headers.get("x-frame-options") === "DENY",
      csp: Boolean(response.headers.get("content-security-policy")?.includes("frame-ancestors 'none'")),
      productionScriptPolicy: !response.headers.get("content-security-policy")?.includes("unsafe-eval"),
    };
    if (pathname === "/api/health") {
      const body = await response.json().catch(() => null);
      checks.health = body?.status === "ok" && body?.app === "translate-free";
      checks.noStore = response.headers.get("cache-control") === "no-store";
    } else await response.body?.cancel();
    const passed = Object.values(checks).every(Boolean);
    console.log(JSON.stringify({ path: pathname, passed, checks }));
    if (!passed) process.exitCode = 1;
  }
} catch {
  console.error("Deployment check failed: connection, timeout or unexpected redirect. Verify the URL and deployment protection settings.");
  process.exitCode = 1;
}
