"use client";

import { useEffect, useMemo, useState } from "react";
import type { OpenPRListItem } from "@/lib/types";

interface OpenPRListProps {
  /** Called with the PR's GitHub URL when a row is clicked. */
  onSelect: (url: string) => void;
  /** Disable interaction while a PR is being fetched by the parent. */
  disabled?: boolean;
}

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  const diff = Date.now() - then;
  const s = Math.round(diff / 1000);
  const m = Math.round(s / 60);
  const h = Math.round(m / 60);
  const d = Math.round(h / 24);
  if (s < 60) return "just now";
  if (m < 60) return `${m}m ago`;
  if (h < 24) return `${h}h ago`;
  if (d < 30) return `${d}d ago`;
  const mo = Math.round(d / 30);
  if (mo < 12) return `${mo}mo ago`;
  return `${Math.round(mo / 12)}y ago`;
}

/** GitHub label colors are hex without the leading #. */
function labelStyle(hex: string): React.CSSProperties {
  const c = hex.replace(/^#/, "") || "8b5cf6";
  return {
    color: `#${c}`,
    backgroundColor: `#${c}1a`, // ~10% alpha
    borderColor: `#${c}40`,
  };
}

function RepoBadge({ repo }: { repo: string }) {
  const [, name] = repo.includes("/") ? repo.split("/") : ["", repo];
  return (
    <span className="chip border-line bg-surface-2 text-muted max-w-[13rem] truncate" title={repo}>
      <svg className="w-3 h-3 shrink-0 text-subtle" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8}
          d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5A2.5 2.5 0 0 0 6.5 22H20V2H6.5A2.5 2.5 0 0 0 4 4.5v15Z" />
      </svg>
      <span className="truncate">{name}</span>
    </span>
  );
}

function Skeleton() {
  return (
    <div className="space-y-2">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="card p-4 flex items-center gap-4 animate-pulse">
          <div className="w-8 h-8 rounded-full bg-elevated" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-2/3 rounded bg-elevated" />
            <div className="h-3 w-1/3 rounded bg-surface-2" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function OpenPRList({ onSelect, disabled }: OpenPRListProps) {
  const [prs, setPrs] = useState<OpenPRListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/github/prs");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load open PRs");
      setPrs(data.prs as OpenPRListItem[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load open PRs");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    if (!prs) return [];
    const q = query.trim().toLowerCase();
    if (!q) return prs;
    return prs.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.repo.toLowerCase().includes(q) ||
        p.user.login.toLowerCase().includes(q) ||
        String(p.number).includes(q)
    );
  }, [prs, query]);

  return (
    <div className="anim-fade-up anim-d5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <h2 className="text-sm font-semibold text-fg">Open pull requests</h2>
          {prs && (
            <span className="chip border-brand/30 bg-brand-soft text-brand">
              {prs.length}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="btn-ghost px-2.5 py-1.5 text-xs"
          title="Refresh"
        >
          <svg
            className="w-3.5 h-3.5"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            style={loading ? { animation: "spin-fast 0.7s linear infinite" } : undefined}
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M16.023 9.348h4.992V4.356M2.985 19.644v-4.992h4.992M2.25 12a9.75 9.75 0 0 1 16.06-7.409L21 6.75M21.75 12a9.75 9.75 0 0 1-16.06 7.409L3 17.25" />
          </svg>
          Refresh
        </button>
      </div>

      {/* Filter */}
      {prs && prs.length > 0 && (
        <div className="relative mb-3">
          <svg className="w-4 h-4 text-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8}
              d="m21 21-4.3-4.3M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z" />
          </svg>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by repo, title, or author…"
            className="input-field pl-9 pr-3 py-2 text-sm"
          />
        </div>
      )}

      {/* States */}
      {loading && !prs && <Skeleton />}

      {error && (
        <div className="flex items-start gap-3 px-4 py-3 bg-danger/10 border border-danger/30 rounded-xl">
          <svg className="w-5 h-5 text-danger mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M12 8v4m0 4h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
          </svg>
          <p className="text-sm text-danger">{error}</p>
        </div>
      )}

      {!loading && !error && prs && filtered.length === 0 && (
        <div className="card p-8 text-center">
          <p className="text-sm text-muted">
            {prs.length === 0 ? "No open pull requests found." : "No PRs match your filter."}
          </p>
        </div>
      )}

      {/* List */}
      {filtered.length > 0 && (
        <ul className="space-y-2 max-h-[30vh] overflow-y-auto pr-1 -mr-1">
          {filtered.map((pr) => (
            <li key={pr.html_url}>
              <button
                type="button"
                onClick={() => !disabled && onSelect(pr.html_url)}
                disabled={disabled}
                className="card-interactive w-full text-left p-4 flex items-center gap-4 group
                  disabled:opacity-60 disabled:pointer-events-none"
              >
                <img
                  src={pr.user.avatar_url}
                  alt={pr.user.login}
                  className="w-8 h-8 rounded-full shrink-0 border border-line-soft"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-sm font-medium text-fg truncate group-hover:text-brand transition-colors">
                      {pr.title}
                    </span>
                    {pr.draft && (
                      <span className="chip border-line bg-surface-2 text-subtle shrink-0">Draft</span>
                    )}
                  </div>
                  <div className="flex items-center flex-wrap gap-x-3 gap-y-1.5 mt-1.5 text-xs text-subtle">
                    <RepoBadge repo={pr.repo} />
                    <span className="font-mono">#{pr.number}</span>
                    <span className="truncate">{pr.user.login}</span>
                    <span>updated {relativeTime(pr.updated_at)}</span>
                    {pr.comments > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8}
                            d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.9 9.9 0 0 1-4-.8L3 20l1.3-3.9A7.6 7.6 0 0 1 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8Z" />
                        </svg>
                        {pr.comments}
                      </span>
                    )}
                    {pr.labels.slice(0, 2).map((l) => (
                      <span key={l.id} className="chip" style={labelStyle(l.color)}>
                        {l.name}
                      </span>
                    ))}
                  </div>
                </div>
                <svg className="w-4 h-4 text-subtle shrink-0 opacity-0 -translate-x-1
                  group-hover:opacity-100 group-hover:translate-x-0 transition-all"
                  fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
