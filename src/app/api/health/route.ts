export function GET() {
  return Response.json(
    { status: "ok", app: "translate-free" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
