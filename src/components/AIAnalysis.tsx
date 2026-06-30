"use client";

import type { ReactElement } from "react";
import type { AIAnalysis, IssueSeverity, RiskLevel } from "@/lib/types";

interface AIAnalysisProps {
  analysis: AIAnalysis | null;
  isLoading: boolean;
  error?: string | null;
}

function RiskBadge({ level }: { level: RiskLevel }) {
  const styles: Record<RiskLevel, string> = {
    low: "bg-accent/10 text-accent border-accent/30",
    medium: "bg-warning/10 text-warning border-warning/30",
    high: "bg-danger/10 text-danger border-danger/30",
    critical: "bg-danger/15 text-danger border-danger/40",
  };
  const icons: Record<RiskLevel, ReactElement> = {
    low: (
      <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
      </svg>
    ),
    medium: (
      <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
      </svg>
    ),
    high: (
      <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
      </svg>
    ),
    critical: (
      <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
      </svg>
    ),
  };
  return (
    <span className={`inline-flex items-center gap-1.5 px-3 py-1 text-sm font-semibold rounded-full border ${styles[level]}`}>
      {icons[level]} {level.charAt(0).toUpperCase() + level.slice(1)} Risk
    </span>
  );
}

function SeverityBadge({ severity }: { severity: IssueSeverity }) {
  const styles: Record<IssueSeverity, string> = {
    critical: "bg-danger/15 text-danger border-danger/40",
    major: "bg-danger/10 text-danger border-danger/30",
    minor: "bg-warning/10 text-warning border-warning/30",
    info: "bg-info/10 text-info border-info/30",
  };
  return (
    <span className={`chip ${styles[severity]}`}>
      {severity}
    </span>
  );
}

function QualityScore({ score }: { score: number }) {
  const pct = (score / 10) * 100;
  const color = score >= 8 ? "bg-accent" : score >= 6 ? "bg-warning" : score >= 4 ? "bg-warning" : "bg-danger";
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1 h-2 bg-surface-2 rounded-full overflow-hidden">
        <div className={`h-full rounded-full transition-all duration-200 ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-sm font-semibold text-fg w-8 text-right font-mono">{score}/10</span>
    </div>
  );
}

export default function AIAnalysisPanel({ analysis, isLoading, error }: AIAnalysisProps) {
  if (isLoading) {
    return (
      <div className="card p-8">
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="relative">
            <div className="w-12 h-12 rounded-full border-2 border-accent/30 border-t-accent animate-spin" />
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="w-5 h-5 rounded-full bg-accent/20 animate-pulse" />
            </div>
          </div>
          <div>
            <p className="text-fg font-medium">Analyzing with AI...</p>
            <p className="text-subtle text-sm mt-1">Deep code review in progress — this may take 30-60 seconds</p>
          </div>
          <div className="flex gap-1 mt-2">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="w-2 h-2 rounded-full bg-accent animate-bounce"
                style={{ animationDelay: `${i * 0.15}s` }}
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="card border-danger/40 p-6">
        <div className="flex items-start gap-3">
          <svg className="w-5 h-5 text-danger mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <div>
            <p className="text-danger font-medium">AI Analysis Failed</p>
            <p className="text-danger/70 text-sm mt-1">{error}</p>
          </div>
        </div>
      </div>
    );
  }

  if (!analysis) {
    return (
      <div className="card p-6 text-center text-subtle text-sm">
        AI analysis will appear here after loading the PR.
      </div>
    );
  }

  const issuesBySeverity = {
    critical: analysis.issues.filter((i) => i.severity === "critical"),
    major: analysis.issues.filter((i) => i.severity === "major"),
    minor: analysis.issues.filter((i) => i.severity === "minor"),
    info: analysis.issues.filter((i) => i.severity === "info"),
  };

  return (
    <div className="space-y-4 anim-fade-up anim-d2">
      {/* Header */}
      <div className="card p-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h3 className="text-sm font-semibold text-muted uppercase tracking-wide mb-2">
              AI Review Summary
            </h3>
            <RiskBadge level={analysis.riskLevel} />
            <p className="text-xs text-subtle mt-2">{analysis.riskReason}</p>
          </div>
          <div className="text-right">
            <div className="text-xs text-subtle mb-2">
              Recommendation
            </div>
            <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg ${
              analysis.reviewRecommendation === "approve"
                ? "bg-accent/10 text-accent"
                : analysis.reviewRecommendation === "request_changes"
                ? "bg-danger/10 text-danger"
                : "bg-info/10 text-info"
            }`}>
              {analysis.reviewRecommendation === "approve" ? (
                <>
                  <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                  </svg>
                  Approve
                </>
              ) : analysis.reviewRecommendation === "request_changes" ? (
                <>
                  <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                  Request Changes
                </>
              ) : (
                <>
                  <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                  </svg>
                  Comment
                </>
              )}
            </span>
          </div>
        </div>

        <p className="mt-4 text-sm text-muted leading-relaxed">{analysis.summary}</p>
      </div>

      {/* Code Quality */}
      <div className="card p-5">
        <h3 className="text-sm font-semibold text-muted uppercase tracking-wide mb-3">
          Code Quality
        </h3>
        <QualityScore score={analysis.codeQuality.score} />
        {analysis.codeQuality.observations.length > 0 && (
          <ul className="mt-3 space-y-1">
            {analysis.codeQuality.observations.map((obs, i) => (
              <li key={i} className="flex items-start gap-2 text-sm text-muted">
                <svg className="w-3.5 h-3.5 text-subtle mt-1 shrink-0" fill="currentColor" viewBox="0 0 8 8">
                  <circle cx="4" cy="4" r="2" />
                </svg>
                <span>{obs}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Issues */}
      {analysis.issues.length > 0 && (
        <div className="card p-5">
          <h3 className="text-sm font-semibold text-muted uppercase tracking-wide mb-3">
            Issues
            <span className="ml-2 text-subtle font-normal font-mono">({analysis.issues.length})</span>
          </h3>
          <div className="space-y-3">
            {analysis.issues.map((issue, i) => (
              <div key={i} className="p-3 bg-surface-2 rounded-lg border border-line-soft anim-fade-up">
                <div className="flex items-start gap-2 flex-wrap">
                  <SeverityBadge severity={issue.severity} />
                  <span className="text-sm font-medium text-fg flex-1">{issue.title}</span>
                </div>
                <p className="mt-1.5 text-sm text-muted leading-relaxed">{issue.description}</p>
                {(issue.file || issue.line) && (
                  <div className="mt-1.5 flex items-center gap-2 text-xs text-subtle font-mono">
                    {issue.file && (
                      <code className="text-brand">{issue.file}</code>
                    )}
                    {issue.line && <span>line {issue.line}</span>}
                  </div>
                )}
                {issue.suggestion && (
                  <div className="mt-2 p-2 bg-brand-soft rounded border border-brand/30 text-xs text-brand">
                    <span className="font-medium">Suggestion: </span>{issue.suggestion}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Suggestions */}
      {analysis.suggestions.length > 0 && (
        <div className="card p-5">
          <h3 className="text-sm font-semibold text-muted uppercase tracking-wide mb-3">
            Suggestions
          </h3>
          <div className="space-y-3">
            {analysis.suggestions.map((sug, i) => (
              <div key={i} className="p-3 bg-surface-2 rounded-lg border border-line-soft anim-fade-up">
                <div className="flex items-center gap-2">
                  <span className={`text-xs px-1.5 py-0.5 rounded ${
                    sug.priority === "high"
                      ? "bg-danger/10 text-danger"
                      : sug.priority === "medium"
                      ? "bg-warning/10 text-warning"
                      : "bg-surface-2 text-muted"
                  }`}>{sug.priority}</span>
                  <span className="text-sm font-medium text-fg">{sug.title}</span>
                </div>
                <p className="mt-1.5 text-sm text-muted">{sug.description}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Security */}
      {analysis.securityConcerns.length > 0 && (
        <div className="card border-danger/40 bg-danger/5 p-5">
          <h3 className="text-sm font-semibold text-danger uppercase tracking-wide mb-3">
            Security Concerns
          </h3>
          <ul className="space-y-2">
            {analysis.securityConcerns.map((concern, i) => (
              <li key={i} className="flex items-start gap-2 text-sm text-danger">
                <svg className="w-4 h-4 text-danger mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                <span>{concern}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Testing Notes */}
      {analysis.testingNotes && (
        <div className="card p-5">
          <h3 className="text-sm font-semibold text-muted uppercase tracking-wide mb-2">
            Testing Notes
          </h3>
          <p className="text-sm text-muted leading-relaxed">{analysis.testingNotes}</p>
        </div>
      )}
    </div>
  );
}
