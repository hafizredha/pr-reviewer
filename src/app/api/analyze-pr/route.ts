import { NextRequest, NextResponse } from "next/server";
import { analyzePR } from "@/lib/ai";
import type { PRData } from "@/lib/types";

export async function POST(request: NextRequest) {
  let prData: PRData;

  try {
    prData = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!prData?.pr || !prData?.files) {
    return NextResponse.json({ error: "Missing required prData fields" }, { status: 400 });
  }

  try {
    const analysis = await analyzePR(prData);
    return NextResponse.json(analysis);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[analyze-pr] Error:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
