import { NextRequest, NextResponse } from "next/server";

const AGENT_URL = process.env.LOCAL_AGENT_URL || "http://localhost:3001";

async function proxyToAgent(request: NextRequest, path: string[]): Promise<NextResponse> {
  const targetPath = "/" + path.join("/");
  const targetUrl = `${AGENT_URL}${targetPath}`;

  const searchParams = request.nextUrl.searchParams.toString();
  const fullUrl = searchParams ? `${targetUrl}?${searchParams}` : targetUrl;

  const headers: HeadersInit = {
    "Content-Type": "application/json",
  };

  let body: string | undefined;
  if (request.method !== "GET" && request.method !== "HEAD") {
    try {
      body = await request.text();
    } catch {
      // ignore empty body
    }
  }

  try {
    const response = await fetch(fullUrl, {
      method: request.method,
      headers,
      body: body || undefined,
      // git clone + npm install on large sites can take minutes — allow 5.
      signal: AbortSignal.timeout(300000),
    });

    const responseBody = await response.text();

    return new NextResponse(responseBody, {
      status: response.status,
      headers: {
        "Content-Type": response.headers.get("Content-Type") || "application/json",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("ECONNREFUSED") || message.includes("fetch failed")) {
      return NextResponse.json(
        {
          error: "Local agent is not running. Start it with: npm run agent:dev",
          agentUrl: AGENT_URL,
        },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
  return proxyToAgent(request, path);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
  return proxyToAgent(request, path);
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
  return proxyToAgent(request, path);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
  return proxyToAgent(request, path);
}
