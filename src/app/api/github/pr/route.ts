import { NextRequest, NextResponse } from "next/server";
import { parsePRUrl, fetchPRData } from "@/lib/github";

export async function GET(request: NextRequest) {
  const url = request.nextUrl.searchParams.get("url");

  if (!url) {
    return NextResponse.json({ error: "Missing 'url' query parameter" }, { status: 400 });
  }

  try {
    const { owner, repo, pullNumber } = parsePRUrl(url);
    const prData = await fetchPRData(owner, repo, pullNumber);
    return NextResponse.json(prData);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = message.includes("Invalid PR URL") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
