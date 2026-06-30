"use client";

import { useState, useEffect } from "react";
import PROverview from "./PROverview";
import DiffViewer from "./DiffViewer";
import AIAnalysisPanel from "./AIAnalysis";
import UserActions from "./UserActions";
import LocalSync from "./LocalSync";
import type { PRData, AIAnalysis } from "@/lib/types";

interface ReviewDashboardProps {
  prData: PRData;
  onBack: () => void;
}

type MainView = "analysis" | "diff" | "local";

export default function ReviewDashboard({ prData, onBack }: ReviewDashboardProps) {
  const [analysis, setAnalysis] = useState<AIAnalysis | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [mainView, setMainView] = useState<MainView>("analysis");
  const [reviewDone, setReviewDone] = useState(false);

  const { pr, files, reviews } = prData;

  useEffect(() => {
    runAnalysis();
  }, []);

  async function runAnalysis() {
    setAnalysisLoading(true);
    setAnalysisError(null);

    try {
      const response = await fetch("/api/analyze-pr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(prData),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Analysis failed");
      }

      setAnalysis(data);
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : "Analysis failed");
    } finally {
      setAnalysisLoading(false);
    }
  }

  const views: { id: MainView; label: string; badge?: string; icon: React.ReactNode }[] = [
    {
      id: "analysis",
      label: "AI Review",
      badge: analysisLoading ? "…" : analysis ? String(analysis.issues.length) : undefined,
      icon: (
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.6}
          d="M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 0 0-3.09 3.09Z" />
      ),
    },
    {
      id: "diff",
      label: "Diff",
      badge: String(files.length),
      icon: (
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.6}
          d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
      ),
    },
    {
      id: "local",
      label: "Local & Preview",
      icon: (
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.6}
          d="M2.25 12.75V12A2.25 2.25 0 0 1 4.5 9.75h15A2.25 2.25 0 0 1 21.75 12v.75m-8.69-6.44-2.12-2.12a1.5 1.5 0 0 0-1.061-.44H4.5A2.25 2.25 0 0 0 2.25 6v12a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9a2.25 2.25 0 0 0-2.25-2.25h-5.379a1.5 1.5 0 0 1-1.06-.44Z" />
      ),
    },
  ];

  return (
    <div className="min-h-screen bg-bg">
      {/* Sticky header */}
      <header className="sticky top-0 z-30 h-14 border-b border-line-soft bg-bg/80 backdrop-blur-md">
        <div className="max-w-[1600px] mx-auto h-full px-4 flex items-center gap-4">
          <button
            onClick={onBack}
            className="btn-ghost px-2.5 py-1.5 text-sm shrink-0"
            aria-label="Back to URL input"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
            <span className="hidden sm:inline">Back</span>
          </button>

          <div className="h-5 w-px bg-line shrink-0" />

          <h1 className="flex-1 min-w-0 flex items-center gap-2 text-sm font-mono">
            <span className="text-subtle hidden sm:inline">{pr.owner}/{pr.repo}</span>
            <span className="text-subtle hidden sm:inline">/</span>
            <span className="text-fg font-medium shrink-0">#{pr.number}</span>
            <span className="text-muted truncate">{pr.title}</span>
          </h1>

          {/* Quick stats */}
          <div className="hidden md:flex items-center gap-3 text-xs font-mono shrink-0">
            <span className="text-accent">+{pr.additions}</span>
            <span className="text-danger">-{pr.deletions}</span>
            <span className="text-subtle">{pr.changed_files} files</span>
          </div>

          <a
            href={pr.html_url}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-ghost px-2.5 py-1.5 text-xs shrink-0"
          >
            <span className="hidden sm:inline">GitHub</span>
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
            </svg>
          </a>
        </div>
      </header>

      <div className="max-w-[1600px] mx-auto px-4 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left rail: PR context + review decision (sticky on desktop) */}
          <aside className="lg:col-span-4 xl:col-span-3 space-y-4 lg:sticky lg:top-[72px]">
            <PROverview pr={pr} reviews={reviews} />
            {!analysisLoading && (
              <UserActions
                owner={pr.owner}
                repo={pr.repo}
                pullNumber={pr.number}
                analysis={analysis}
                onReviewSubmitted={() => setReviewDone(true)}
              />
            )}
          </aside>

          {/* Main: evidence (AI review / diff / local preview) */}
          <main className="lg:col-span-8 xl:col-span-9 min-w-0">
            {/* Unified view tabs (sticky, all breakpoints) */}
            <div className="sticky top-[60px] z-20 -mx-1 mb-4">
              <div className="flex gap-1 bg-surface/80 backdrop-blur border border-line-soft rounded-xl p-1">
                {views.map((v) => {
                  const active = mainView === v.id;
                  return (
                    <button
                      key={v.id}
                      onClick={() => setMainView(v.id)}
                      aria-current={active ? "page" : undefined}
                      className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-sm font-medium
                        cursor-pointer transition-colors duration-200
                        ${active ? "bg-elevated text-fg shadow-sm" : "text-muted hover:text-fg hover:bg-surface-2"}`}
                    >
                      <svg className={`w-4 h-4 ${active ? "text-brand" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        {v.icon}
                      </svg>
                      <span className="hidden sm:inline">{v.label}</span>
                      {v.badge && (
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono leading-none
                            ${active ? "bg-brand text-white" : "bg-surface-2 text-subtle"}`}
                        >
                          {v.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Views are kept mounted (visibility-toggled) so diff selection and
                a running preview survive tab switches. */}
            <div className={mainView === "analysis" ? "anim-fade-in" : "hidden"}>
              <AIAnalysisPanel analysis={analysis} isLoading={analysisLoading} error={analysisError} />
            </div>
            <div className={mainView === "diff" ? "anim-fade-in" : "hidden"}>
              <DiffViewer files={files} />
            </div>
            <div className={mainView === "local" ? "anim-fade-in" : "hidden"}>
              <LocalSync pr={pr} files={files} />
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
