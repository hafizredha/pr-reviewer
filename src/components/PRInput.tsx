"use client";

import { useState } from "react";
import OpenPRList from "./OpenPRList";

interface PRInputProps {
  onSubmit: (url: string) => void;
  isLoading: boolean;
  error?: string | null;
}

const FEATURES = [
  {
    label: "AI Analysis",
    desc: "Deep code review powered by Gemini",
    icon: (
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.5}
        d="M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 0 0-3.09 3.09ZM18.259 8.715 18 9.75l-.259-1.035a3.375 3.375 0 0 0-2.456-2.456L14.25 6l1.035-.259a3.375 3.375 0 0 0 2.456-2.456L18 2.25l.259 1.035a3.375 3.375 0 0 0 2.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 0 0-2.456 2.456Z"
      />
    ),
  },
  {
    label: "Local Sync",
    desc: "Auto-checkout the PR branch locally",
    icon: (
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.5}
        d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99"
      />
    ),
  },
  {
    label: "Live Preview",
    desc: "See the change on the real page",
    icon: (
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.5}
        d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"
      />
    ),
  },
];

export default function PRInput({ onSubmit, isLoading, error }: PRInputProps) {
  const [url, setUrl] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (url.trim()) onSubmit(url.trim());
  };

  return (
    <div className="relative min-h-screen overflow-hidden">
      {/* dotted grid + floating brand glow */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-grid" />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-32 left-1/2 h-80 w-[40rem] rounded-full
          bg-brand/20 blur-[120px]"
        style={{ animation: "float-glow 9s ease-in-out infinite" }}
      />

      {/* Hero — centered in the viewport; list flows directly under the cards */}
      <div className="relative min-h-screen flex items-center justify-center px-4 pt-28 pb-20">
       <div className="w-full max-w-2xl">
        <div className="text-center mb-10">
          <div
            className="anim-scale-in inline-flex items-center justify-center w-16 h-16 rounded-2xl mb-6
              border border-brand/30 shadow-glow"
            style={{
              background:
                "linear-gradient(160deg, rgb(139 92 246 / 0.22), rgb(99 102 241 / 0.08))",
            }}
          >
            <svg className="w-8 h-8 text-brand" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M6 3v12m0 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm12-3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 0v6a6 6 0 0 1-6 6h-2"
              />
            </svg>
          </div>

          <div className="anim-fade-up anim-d1">
            <span
              className="inline-flex items-center gap-1.5 rounded-full border border-brand/30 bg-brand-soft
                px-3 py-1 text-xs font-medium text-brand mb-5"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-brand" />
              AI-powered code review
            </span>
          </div>

          <h1 className="anim-fade-up anim-d2 font-mono text-5xl font-bold tracking-tight">
            <span className="bg-gradient-to-br from-fg to-muted bg-clip-text text-transparent">
              PR Reviewer
            </span>
          </h1>
          <p className="anim-fade-up anim-d3 mt-4 text-lg text-muted">
            Analyze, preview, and review pull requests — without leaving your flow.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="anim-fade-up anim-d4 space-y-4">
          <label htmlFor="pr-url" className="block text-sm font-medium text-muted mb-2">
            GitHub Pull Request URL
          </label>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              id="pr-url"
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://github.com/owner/repo/pull/123"
              className="input-field flex-1 px-4 py-3 text-sm font-mono"
              disabled={isLoading}
              autoFocus
            />
            <button
              type="submit"
              disabled={isLoading || !url.trim()}
              className="btn-primary px-6 py-3 text-sm whitespace-nowrap"
            >
              {isLoading ? (
                <>
                  <svg
                    className="w-4 h-4"
                    viewBox="0 0 24 24"
                    fill="none"
                    style={{ animation: "spin-fast 0.6s linear infinite" }}
                  >
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 0 1 8-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  Fetching…
                </>
              ) : (
                <>
                  Review PR
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                  </svg>
                </>
              )}
            </button>
          </div>

          {error && (
            <div className="anim-scale-in flex items-start gap-3 px-4 py-3 bg-danger/10 border border-danger/30 rounded-xl">
              <svg className="w-5 h-5 text-danger mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M12 8v4m0 4h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
              </svg>
              <p className="text-sm text-danger">{error}</p>
            </div>
          )}
        </form>

        <div className="mt-10 grid grid-cols-1 sm:grid-cols-3 gap-4">
          {FEATURES.map((item, i) => (
            <div
              key={item.label}
              className={`card-interactive anim-fade-up p-4 anim-d${i + 4}`}
            >
              <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-brand-soft mb-3">
                <svg className="w-5 h-5 text-brand" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  {item.icon}
                </svg>
              </div>
              <div className="text-sm font-medium text-fg">{item.label}</div>
              <div className="text-xs text-subtle mt-1">{item.desc}</div>
            </div>
          ))}
        </div>

        {/* Open PRs — directly below the feature cards */}
        <div className="mt-10">
          <OpenPRList onSelect={onSubmit} disabled={isLoading} />
        </div>
       </div>
      </div>
    </div>
  );
}
