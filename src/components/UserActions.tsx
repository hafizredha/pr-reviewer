"use client";

import { useEffect, useState } from "react";
import type { ReviewAction, AIAnalysis } from "@/lib/types";

interface UserActionsProps {
  owner: string;
  repo: string;
  pullNumber: number;
  analysis?: AIAnalysis | null;
  onReviewSubmitted?: (action: ReviewAction) => void;
}

export default function UserActions({
  owner,
  repo,
  pullNumber,
  analysis,
  onReviewSubmitted,
}: UserActionsProps) {
  const [selectedAction, setSelectedAction] = useState<ReviewAction | null>(null);
  const [comment, setComment] = useState(analysis?.reviewComment || "");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<ReviewAction | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Pre-fill comment when the AI analysis arrives (or changes). Keyed on the
  // analysis comment so it fires once per analysis — clearing the textarea
  // afterwards won't re-trigger it.
  useEffect(() => {
    if (analysis?.reviewComment) {
      setComment(analysis.reviewComment);
    }
  }, [analysis?.reviewComment]);

  const handleSubmit = async () => {
    if (!selectedAction) return;

    if (selectedAction === "REQUEST_CHANGES" && !comment.trim()) {
      setError("Please provide a comment when requesting changes.");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/github/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner,
          repo,
          pullNumber,
          event: selectedAction,
          body: comment,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to submit review");
      }

      setSubmitted(selectedAction);
      onReviewSubmitted?.(selectedAction);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit review");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (submitted) {
    const messages: Record<ReviewAction, { text: string; color: string; iconBg: string }> = {
      APPROVE: { text: "PR Approved!", color: "text-accent", iconBg: "bg-accent-soft text-accent" },
      REQUEST_CHANGES: { text: "Changes Requested", color: "text-danger", iconBg: "bg-danger/15 text-danger" },
      COMMENT: { text: "Comment Posted", color: "text-info", iconBg: "bg-info/15 text-info" },
    };
    const { text, color, iconBg } = messages[submitted];
    return (
      <div className="card p-6 text-center anim-fade-up anim-d3">
        <div className={`mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full ${iconBg}`}>
          {submitted === "APPROVE" ? (
            <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          ) : submitted === "REQUEST_CHANGES" ? (
            <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          ) : (
            <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
            </svg>
          )}
        </div>
        <p className={`text-lg font-semibold ${color}`}>{text}</p>
        <p className="text-subtle text-sm mt-1">
          Your review has been submitted to GitHub.
        </p>
        <a
          href={`https://github.com/${owner}/${repo}/pull/${pullNumber}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 mt-4 text-sm text-brand hover:text-brand-hover transition-colors duration-200 cursor-pointer"
        >
          View on GitHub
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
          </svg>
        </a>
      </div>
    );
  }

  const approveIcon = (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
  );
  const requestChangesIcon = (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
    </svg>
  );
  const commentIcon = (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
    </svg>
  );

  return (
    <div className="card p-5 anim-fade-up anim-d3">
      <h3 className="text-sm font-semibold text-muted uppercase tracking-wide mb-4">
        Submit Review
      </h3>

      {/* Action selection */}
      <div className="grid grid-cols-3 gap-3 mb-4">
        {(
          [
            {
              action: "APPROVE" as ReviewAction,
              label: "Approve",
              icon: approveIcon,
              desc: "LGTM",
              activeClass: "border-accent bg-accent-soft text-accent",
              hoverClass: "hover:border-accent/40 hover:bg-accent/10",
            },
            {
              action: "REQUEST_CHANGES" as ReviewAction,
              label: "Request Changes",
              icon: requestChangesIcon,
              desc: "Needs work",
              activeClass: "border-danger bg-danger/15 text-danger",
              hoverClass: "hover:border-danger/40 hover:bg-danger/10",
            },
            {
              action: "COMMENT" as ReviewAction,
              label: "Comment",
              icon: commentIcon,
              desc: "No decision",
              activeClass: "border-info bg-info/15 text-info",
              hoverClass: "hover:border-info/40 hover:bg-info/10",
            },
          ] as const
        ).map(({ action, label, icon, desc, activeClass, hoverClass }) => (
          <button
            key={action}
            onClick={() => setSelectedAction(action)}
            className={`p-3 rounded-lg border text-center transition-all duration-200 cursor-pointer
              ${selectedAction === action
                ? activeClass + " border-2"
                : "border-line text-muted " + hoverClass
              }`}
          >
            <div className="flex justify-center mb-1.5">{icon}</div>
            <div className="text-xs font-medium">{label}</div>
            <div className="text-xs opacity-50">{desc}</div>
          </button>
        ))}
      </div>

      {/* Comment box */}
      <div className="mb-4">
        <label className="block text-xs font-medium text-muted mb-2">
          Review Comment
          {selectedAction === "REQUEST_CHANGES" && (
            <span className="text-danger ml-1">*required</span>
          )}
        </label>
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder={
            selectedAction === "APPROVE"
              ? "Optional approval comment..."
              : selectedAction === "REQUEST_CHANGES"
              ? "Describe the changes needed..."
              : "Add a general comment..."
          }
          rows={5}
          className="input-field resize-none"
        />
      </div>

      {error && (
        <div className="mb-4 flex items-start gap-2 p-3 bg-danger/10 border border-danger/30 rounded-lg text-sm text-danger">
          <svg className="w-4 h-4 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          {error}
        </div>
      )}

      <button
        onClick={handleSubmit}
        disabled={!selectedAction || isSubmitting}
        className={`w-full py-3 px-4 rounded-lg font-medium text-sm transition-all duration-200
          flex items-center justify-center gap-2
          ${!selectedAction || isSubmitting
            ? "bg-surface-2 text-subtle cursor-not-allowed"
            : selectedAction === "APPROVE"
            ? "btn-success"
            : selectedAction === "REQUEST_CHANGES"
            ? "btn-danger"
            : "btn-primary"
          }`}
      >
        {isSubmitting ? (
          <>
            <svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            Submitting...
          </>
        ) : selectedAction ? (
          `Submit ${selectedAction === "APPROVE" ? "Approval" : selectedAction === "REQUEST_CHANGES" ? "Changes Request" : "Comment"}`
        ) : (
          "Select an action above"
        )}
      </button>

      <p className="mt-3 text-xs text-subtle text-center">
        This will submit your review directly to GitHub via the API.
      </p>
    </div>
  );
}
