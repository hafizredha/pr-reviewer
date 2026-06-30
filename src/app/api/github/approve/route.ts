import { NextRequest, NextResponse } from "next/server";
import { submitReview } from "@/lib/github";

interface ApproveBody {
  owner: string;
  repo: string;
  pullNumber: number;
  event: "APPROVE" | "REQUEST_CHANGES" | "COMMENT";
  body: string;
}

export async function POST(request: NextRequest) {
  let body: ApproveBody;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { owner, repo, pullNumber, event, body: reviewBody } = body;

  if (!owner || !repo || !pullNumber || !event) {
    return NextResponse.json(
      { error: "Missing required fields: owner, repo, pullNumber, event" },
      { status: 400 }
    );
  }

  if (!["APPROVE", "REQUEST_CHANGES", "COMMENT"].includes(event)) {
    return NextResponse.json(
      { error: "Invalid event. Must be APPROVE, REQUEST_CHANGES, or COMMENT" },
      { status: 400 }
    );
  }

  if (event === "REQUEST_CHANGES" && !reviewBody?.trim()) {
    return NextResponse.json(
      { error: "A review body is required when requesting changes" },
      { status: 400 }
    );
  }

  try {
    await submitReview(owner, repo, pullNumber, event, reviewBody || "");
    return NextResponse.json({ success: true, event });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
