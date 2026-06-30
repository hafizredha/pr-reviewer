"use client";

import type { GitHubPR, GitHubReview } from "@/lib/types";

interface PROverviewProps {
  pr: GitHubPR;
  reviews: GitHubReview[];
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function StateBadge({ state, draft }: { state: GitHubPR["state"]; draft: boolean }) {
  if (draft) {
    return (
      <span className="px-2.5 py-1 text-xs font-medium rounded-full bg-surface-2 text-muted border border-line">
        Draft
      </span>
    );
  }
  const styles = {
    open: "bg-accent/15 text-accent border-accent/30",
    closed: "bg-danger/10 text-danger border-danger/30",
    merged: "bg-brand-soft text-brand border-brand/30",
  };
  return (
    <span className={`px-2.5 py-1 text-xs font-medium rounded-full border ${styles[state]}`}>
      {state.charAt(0).toUpperCase() + state.slice(1)}
    </span>
  );
}

export default function PROverview({ pr, reviews }: PROverviewProps) {
  const approvals = reviews.filter((r) => r.state === "APPROVED").length;
  const changesRequested = reviews.filter((r) => r.state === "CHANGES_REQUESTED").length;

  return (
    <div className="card overflow-hidden anim-fade-up anim-d1">
      <div className="p-5 border-b border-line-soft">
        <div className="flex items-start gap-3 flex-wrap">
          <StateBadge state={pr.state} draft={pr.draft} />
          <h2 className="text-lg font-semibold text-fg font-mono flex-1 min-w-0">
            {pr.title}
            <span className="ml-2 text-subtle font-normal text-sm font-mono">#{pr.number}</span>
          </h2>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-4 text-sm text-muted">
          <div className="flex items-center gap-1.5">
            <img
              src={pr.user.avatar_url}
              alt={pr.user.login}
              className="w-5 h-5 rounded-full"
            />
            <a href={pr.user.html_url} target="_blank" rel="noopener noreferrer"
              className="text-brand hover:text-brand-hover transition-colors cursor-pointer">
              {pr.user.login}
            </a>
            <span>opened on {formatDate(pr.created_at)}</span>
          </div>
          <span className="text-subtle">•</span>
          <span>Updated {formatDate(pr.updated_at)}</span>
          {pr.merged_at && (
            <>
              <span className="text-subtle">•</span>
              <span>Merged {formatDate(pr.merged_at)}</span>
            </>
          )}
        </div>

        {pr.body && (
          <div className="mt-4 p-3 bg-surface-2 rounded-lg text-sm text-muted whitespace-pre-wrap max-h-32 overflow-y-auto">
            {pr.body}
          </div>
        )}
      </div>

      <div className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="text-center">
          <div className="text-2xl font-bold text-fg font-mono">{pr.changed_files}</div>
          <div className="text-xs text-subtle mt-1">Files changed</div>
        </div>
        <div className="text-center">
          <div className="text-2xl font-bold text-accent font-mono">+{pr.additions}</div>
          <div className="text-xs text-subtle mt-1">Additions</div>
        </div>
        <div className="text-center">
          <div className="text-2xl font-bold text-danger font-mono">-{pr.deletions}</div>
          <div className="text-xs text-subtle mt-1">Deletions</div>
        </div>
        <div className="text-center">
          <div className="text-2xl font-bold text-fg font-mono">{pr.commits}</div>
          <div className="text-xs text-subtle mt-1">Commits</div>
        </div>
      </div>

      <div className="px-5 pb-5 flex flex-wrap gap-3">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted">Branch:</span>
          <code className="px-2 py-0.5 bg-surface-2 rounded text-warning text-xs font-mono">{pr.base.ref}</code>
          <span className="text-subtle">←</span>
          <code className="px-2 py-0.5 bg-surface-2 rounded text-brand text-xs font-mono">{pr.head.ref}</code>
        </div>

        {pr.labels.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            {pr.labels.map((label) => (
              <span
                key={label.id}
                className="chip text-xs font-medium"
                style={{
                  backgroundColor: `#${label.color}20`,
                  color: `#${label.color}`,
                  border: `1px solid #${label.color}40`,
                }}
              >
                {label.name}
              </span>
            ))}
          </div>
        )}

        {reviews.length > 0 && (
          <div className="flex items-center gap-3 text-sm ml-auto">
            {approvals > 0 && (
              <span className="flex items-center gap-1 text-accent">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
                {approvals} approval{approvals !== 1 ? "s" : ""}
              </span>
            )}
            {changesRequested > 0 && (
              <span className="flex items-center gap-1 text-danger">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
                {changesRequested} changes requested
              </span>
            )}
          </div>
        )}
      </div>

      <div className="px-5 pb-4 border-t border-line-soft pt-4">
        <a
          href={pr.html_url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-brand hover:text-brand-hover transition-colors cursor-pointer flex items-center gap-1.5"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
          </svg>
          View on GitHub
        </a>
      </div>
    </div>
  );
}
