// Every /api/* request goes to lib/api.ts, which holds the routes and the rules.

import { handleApi } from "@/lib/api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function handle(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const host = request.headers.get("host") || url.host;
  const scheme = (request.headers.get("x-forwarded-proto") || "https").split(",")[0].trim();
  const rawBody = request.method === "GET" ? null : await request.text();
  const { status, body } = await handleApi({
    method: request.method,
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    rawBody,
    baseUrl: `${scheme}://${host}`,
  });
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
