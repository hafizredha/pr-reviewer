import { NextRequest, NextResponse } from "next/server";
import { fetchOpenPRs } from "@/lib/github";

// Don't cache — the list should reflect the latest PR activity on each load.
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const limitParam = request.nextUrl.searchParams.get("limit");
  const limit = limitParam ? Math.max(1, Math.min(100, parseInt(limitParam, 10) || 50)) : 50;

  try {
    const prs = await fetchOpenPRs(limit);
    return NextResponse.json({ prs });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
