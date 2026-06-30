"use client";

import { useState, useCallback, useRef } from "react";
import type { GitHubPR, GitHubFile } from "@/lib/types";

interface LocalSyncProps {
  pr: GitHubPR;
  files: GitHubFile[];
}

type Phase = "idle" | "scanning" | "found" | "not_found" | "checking_out" | "ready" | "error";

interface ScanResult {
  found: boolean;
  path: string | null;
  scanDirs?: string[];
}

interface DirListing {
  path: string;
  parent: string | null;
  entries: { name: string; path: string; isRepo: boolean }[];
}

interface CheckoutResponse {
  success: boolean;
  branch: string;
  previousBranch?: string;
  error?: string;
}

interface PreviewResponse {
  success: boolean;
  url?: string;
  port?: number;
  command?: string;
  error?: string;
  logs?: string[];
}

interface ResolvedComponent {
  name: string;
  files: string[];
  pageSlugs: { slug: string; title: string }[];
  sampleBlocks: unknown[] | null;
}

interface ResolvedRoute {
  route: string;
  source: "page-file" | "dynamic-page";
  title?: string;
  file?: string;
}

interface ResolveResult {
  isSourceflow: boolean;
  hasComponentPreviewPage: boolean;
  componentPreviewRoute: string;
  components: ResolvedComponent[];
  routes: ResolvedRoute[];
  affectsAllDynamicPages: boolean;
  notes: string[];
}

async function agentFetch<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/agent/${path}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Agent request failed (${res.status})`);
  return data as T;
}

export default function LocalSync({ pr, files }: LocalSyncProps) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [repoPath, setRepoPath] = useState<string | null>(null);
  const [scanDirs, setScanDirs] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [checkout, setCheckout] = useState<CheckoutResponse | null>(null);

  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [iframeLoading, setIframeLoading] = useState(false); // iframe content compiling/navigating
  const [previewFailed, setPreviewFailed] = useState<PreviewResponse | null>(null);
  const [customCommand, setCustomCommand] = useState("");
  const [cloning, setCloning] = useState(false);

  const [resolved, setResolved] = useState<ResolveResult | null>(null);
  const [activeTarget, setActiveTarget] = useState<string | null>(null); // label of current preview target

  // Folder browser (lets the user point the scan at a specific folder)
  const [browserOpen, setBrowserOpen] = useState(false);
  const [listing, setListing] = useState<DirListing | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const [browserError, setBrowserError] = useState<string | null>(null);

  const iframeRef = useRef<HTMLIFrameElement>(null);
  // Content blocks queued to post to the /components page once the iframe loads.
  const pendingBlocks = useRef<unknown[] | null>(null);

  const repoOwner = pr.owner;
  const prOwner = pr.head?.repo?.full_name?.split("/")[0] || pr.owner;
  const isFork = prOwner !== repoOwner;

  const changedPaths = files.map((f) => f.filename);

  const scan = useCallback(
    async (scanDir?: string) => {
      setPhase("scanning");
      setError(null);
      setBrowserOpen(false);
      try {
        const result = await agentFetch<ScanResult>("scan-repos", {
          owner: pr.owner,
          repo: pr.repo,
          ...(scanDir ? { scanDir } : {}),
        });
        if (result.found && result.path) {
          setRepoPath(result.path);
          setPhase("found");
        } else {
          setScanDirs(result.scanDirs || []);
          setPhase("not_found");
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setPhase("error");
      }
    },
    [pr.owner, pr.repo]
  );

  // Folder browser: list a directory's subfolders via the agent.
  const browseTo = useCallback(async (dir?: string) => {
    setBrowsing(true);
    setBrowserError(null);
    try {
      const result = await agentFetch<DirListing>("list-dirs", dir ? { dir } : {});
      setListing(result);
    } catch (err) {
      setBrowserError(err instanceof Error ? err.message : String(err));
    } finally {
      setBrowsing(false);
    }
  }, []);

  const openBrowser = useCallback(() => {
    setBrowserOpen(true);
    if (!listing) browseTo();
  }, [listing, browseTo]);

  const cloneRepo = useCallback(async () => {
    setCloning(true);
    setError(null);
    const targetParent = scanDirs[0];
    const cloneUrl =
      pr.base?.repo?.clone_url || `https://github.com/${pr.owner}/${pr.repo}.git`;
    try {
      const result = await agentFetch<{ success: boolean; repoPath?: string; path?: string; error?: string }>(
        "setup-repo",
        {
          owner: pr.owner,
          repo: pr.repo,
          cloneUrl,
          targetDir: targetParent ? `${targetParent}/${pr.repo}` : undefined,
          baseBranch: pr.base.ref,
        }
      );
      const newPath = result.repoPath || result.path;
      if (result.success && newPath) {
        setRepoPath(newPath);
        setPhase("found");
      } else {
        setError(result.error || "Clone failed");
        setPhase("error");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPhase("error");
    } finally {
      setCloning(false);
    }
  }, [scanDirs, pr.owner, pr.repo, pr.base?.repo?.clone_url, pr.base.ref]);

  // Resolve which pages/components the changed files touch. Best-effort —
  // returns the result so callers can tell whether anything mapped.
  const runResolve = useCallback(
    async (path: string): Promise<ResolveResult | null> => {
      try {
        const r = await agentFetch<ResolveResult>("resolve-routes", {
          repoPath: path,
          files: changedPaths,
        });
        setResolved(r);
        return r;
      } catch {
        return null;
      }
    },
    [changedPaths]
  );

  const applyCheckout = useCallback(async () => {
    if (!repoPath) return;
    setPhase("checking_out");
    setError(null);
    try {
      const result = await agentFetch<CheckoutResponse>("checkout-pr", {
        repoPath,
        headRef: pr.head.ref,
        headSha: pr.head.sha,
        prOwner,
        repoOwner,
      });
      setCheckout(result);
      if (result.success) {
        setPhase("ready");
        // First pass — may have no CMS data yet (sourceflow init runs at preview).
        await runResolve(repoPath);
      } else {
        setError(result.error || "Checkout failed");
        setPhase("error");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPhase("error");
    }
  }, [repoPath, pr.head.ref, pr.head.sha, prOwner, repoOwner, runResolve]);

  const launchPreview = useCallback(
    async (command?: string) => {
      if (!repoPath) return;
      setPreviewLoading(true);
      setError(null);
      setPreviewFailed(null);
      try {
        // Next 16's default Turbopack dev worker reload-loops in Firefox and can
        // hang serving nothing at all (ERR_EMPTY_RESPONSE) on large SourceFlow
        // sites, so ask the agent to run the dev server on webpack instead. The
        // agent only applies this to Next >=16 (older sites already use webpack).
        // (Custom commands are left exactly as the user typed them.)
        const result = await agentFetch<PreviewResponse>("start-preview", {
          repoPath,
          ...(command ? { command } : { preferWebpack: true }),
        });
        if (result.url) {
          setPreview(result);
          setIframeLoading(true); // iframe will mount & compile the first page
          setActiveTarget("home");
          // Re-resolve now that `sourceflow init` has created .sourceflow/ —
          // this is when CMS pages become mappable.
          if (!resolved || resolved.routes.length === 0) {
            runResolve(repoPath);
          }
        } else {
          // Failed to produce a URL — surface logs + custom command input.
          setPreviewFailed(result);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setPreviewLoading(false);
      }
    },
    [repoPath, resolved, runResolve]
  );

  const stopPreview = useCallback(async () => {
    try {
      await agentFetch("stop-preview", {});
    } catch {
      /* ignore */
    }
    setPreview(null);
    setPreviewFailed(null);
    setActiveTarget(null);
    pendingBlocks.current = null;
  }, []);

  // Navigate the preview iframe to a route.
  const openRoute = useCallback(
    (route: string, label: string) => {
      if (!preview?.url || !iframeRef.current) return;
      pendingBlocks.current = null;
      setActiveTarget(label);
      setIframeLoading(true);
      const clean = route === "/" ? "" : route;
      iframeRef.current.src = `${preview.url}${clean}`;
    },
    [preview?.url]
  );

  // Open the isolated component preview: load /components, then postMessage the blocks.
  const previewComponent = useCallback(
    (comp: ResolvedComponent) => {
      if (!preview?.url || !iframeRef.current || !comp.sampleBlocks) return;
      pendingBlocks.current = comp.sampleBlocks;
      setActiveTarget(`component:${comp.name}`);
      setIframeLoading(true);
      const route = resolved?.componentPreviewRoute || "/components";
      // Setting src triggers onLoad → we post the content there.
      iframeRef.current.src = `${preview.url}${route}`;
    },
    [preview?.url, resolved?.componentPreviewRoute]
  );

  const handleIframeLoad = useCallback(() => {
    setIframeLoading(false);
    if (pendingBlocks.current && iframeRef.current?.contentWindow && preview?.url) {
      iframeRef.current.contentWindow.postMessage(
        { type: "SET_CONTENT", message: JSON.stringify(pendingBlocks.current) },
        new URL(preview.url).origin
      );
    }
  }, [preview?.url]);

  return (
    <div className="card overflow-hidden p-0 anim-fade-up">
      <div className="p-4 border-b border-line-soft flex items-center justify-between">
        <h3 className="text-sm font-semibold text-fg flex items-center gap-2">
          <svg className="w-4 h-4 text-brand" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2" />
          </svg>
          Local Sync &amp; Preview
        </h3>
        <code className="text-[11px] text-subtle font-mono">{pr.head.ref}</code>
      </div>

      <div className="p-4 space-y-4">
        <p className="text-[11px] text-subtle leading-relaxed">
          Checks out the PR branch in your local clone, runs its dev server, and opens the preview
          on the exact page(s) that render the changed components. Never pushes, deletes, or runs
          PR-supplied commands.
        </p>

        {phase === "idle" && (
          <div className="space-y-2">
            <button onClick={() => scan()} className="btn-primary w-full py-2.5">
              <SearchIcon />
              Find local repo &amp; apply changes
            </button>
            <button onClick={openBrowser} className="btn-secondary w-full py-2 text-xs">
              <FolderIcon />
              Browse for a folder…
            </button>
          </div>
        )}

        {browserOpen && (
          <FolderBrowser
            listing={listing}
            busy={browsing}
            error={browserError}
            onNavigate={browseTo}
            onSelect={(dir) => scan(dir)}
            onClose={() => setBrowserOpen(false)}
          />
        )}

        {phase === "scanning" && (
          <div className="flex items-center gap-2 text-sm text-muted py-2">
            <Spinner /> Scanning for <span className="font-mono">{pr.owner}/{pr.repo}</span>…
          </div>
        )}

        {phase === "not_found" && (
          <div className="space-y-3">
            <div className="text-sm text-warning">
              Couldn&apos;t find <span className="font-mono">{pr.owner}/{pr.repo}</span> locally.
            </div>
            {scanDirs.length > 0 && (
              <div className="text-[11px] text-subtle font-mono">
                Searched: {scanDirs.join(", ")}.
              </div>
            )}

            <button
              onClick={cloneRepo}
              disabled={cloning}
              className="btn-primary w-full disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {cloning ? (
                <><Spinner /> Cloning &amp; installing…</>
              ) : (
                <>Clone it{scanDirs[0] ? ` into ${scanDirs[0]}/${pr.repo}` : ""}</>
              )}
            </button>
            <button onClick={openBrowser} className="btn-secondary w-full py-2 text-xs">
              <FolderIcon />
              Browse for the folder…
            </button>
            <p className="text-[11px] text-subtle">
              Already on disk elsewhere? <button onClick={openBrowser} className="text-brand hover:text-brand-hover underline transition-colors duration-200 cursor-pointer">Browse</button> to it,
              or set <code className="font-mono text-muted">REPO_SCAN_DIRS</code> in <code className="font-mono text-muted">.env.local</code> then{" "}
              <button onClick={() => scan()} className="text-brand hover:text-brand-hover underline transition-colors duration-200 cursor-pointer">
                rescan
              </button>
              . Otherwise clone it (runs <code className="font-mono text-muted">git clone</code> + <code className="font-mono text-muted">npm install</code>; a few minutes for large sites).
            </p>
          </div>
        )}

        {(phase === "found" || phase === "checking_out") && repoPath && (
          <div className="space-y-3">
            <div className="text-xs text-muted">
              Found at <code className="text-fg font-mono">{repoPath}</code>
            </div>
            {isFork && (
              <div className="text-[11px] text-warning">
                PR is from fork <code className="font-mono">{prOwner}</code> — it&apos;ll be added as a temporary remote.
              </div>
            )}
            <button
              onClick={applyCheckout}
              disabled={phase === "checking_out"}
              className="btn-primary w-full py-2.5 disabled:opacity-50"
            >
              {phase === "checking_out" ? (
                <><Spinner /> Checking out {pr.head.ref}…</>
              ) : (
                <><BranchIcon /> Apply: checkout <code className="font-mono">{pr.head.ref}</code></>
              )}
            </button>
          </div>
        )}

        {phase === "ready" && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm text-accent">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              Checked out <code className="font-mono">{checkout?.branch}</code>
              {checkout?.previousBranch && (
                <span className="text-subtle text-xs font-mono">(was {checkout.previousBranch})</span>
              )}
            </div>

            {preview?.url ? (
              <PreviewControls
                preview={preview}
                resolved={resolved}
                activeTarget={activeTarget}
                onOpenRoute={openRoute}
                onPreviewComponent={previewComponent}
                onReload={() => {
                  if (iframeRef.current) {
                    setIframeLoading(true);
                    iframeRef.current.src = iframeRef.current.src;
                  }
                }}
                onStop={stopPreview}
                onRecheck={() => repoPath && runResolve(repoPath)}
              />
            ) : previewFailed ? (
              <div className="space-y-2">
                <div className="text-xs text-danger">
                  Preview didn&apos;t start
                  {previewFailed.command ? (
                    <> — <code className="font-mono">{previewFailed.command}</code></>
                  ) : null}
                  . {previewFailed.error}
                </div>
                {previewFailed.logs && previewFailed.logs.length > 0 && (
                  <pre className="text-[10px] leading-relaxed text-subtle bg-bg border border-line-soft rounded-lg p-2.5 max-h-40 overflow-auto whitespace-pre-wrap font-mono">
                    {previewFailed.logs.slice(-25).join("\n")}
                  </pre>
                )}
                <label className="block text-[11px] text-muted">
                  Run a custom command. The dev server is appended automatically if you only
                  enter a setup step (chain more with <code className="font-mono">&amp;&amp;</code>):
                </label>
                <input
                  type="text"
                  value={customCommand}
                  onChange={(e) => setCustomCommand(e.target.value)}
                  placeholder={`npx sourceflow init ${pr.repo}`}
                  className="input-field bg-bg text-xs font-mono"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && customCommand.trim()) launchPreview(customCommand.trim());
                  }}
                />
                <div className="flex gap-2">
                  <button
                    onClick={() => launchPreview(customCommand.trim() || undefined)}
                    disabled={previewLoading}
                    className="btn-primary flex-1 text-xs py-2 disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {previewLoading ? (
                      <><Spinner /> Starting…</>
                    ) : (
                      "Run command"
                    )}
                  </button>
                  <button
                    onClick={() => setPreviewFailed(null)}
                    className="btn-secondary px-3 py-2 text-xs"
                  >
                    Cancel
                  </button>
                </div>
                <p className="text-[10px] text-subtle">
                  Only git/npm/npx/node/yarn/pnpm commands are permitted.
                </p>
              </div>
            ) : (
              <button
                onClick={() => launchPreview()}
                disabled={previewLoading}
                className="btn-success w-full py-2.5 disabled:opacity-50"
              >
                {previewLoading ? (
                  <><Spinner /> Starting dev server…</>
                ) : (
                  <><PlayIcon /> Launch live preview</>
                )}
              </button>
            )}
          </div>
        )}

        {error && (
          <div className="text-xs text-danger bg-danger/10 border border-danger/30 rounded-lg p-2.5 whitespace-pre-wrap font-mono">
            {error}
          </div>
        )}
      </div>

      {(preview?.url || previewLoading) && (
        <div className="border-t border-line-soft">
          <div className="px-4 py-1.5 bg-bg text-[11px] text-subtle flex items-center justify-between font-mono">
            <span className="flex items-center gap-1.5 truncate">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  preview?.url && !iframeLoading ? "bg-accent" : "bg-warning animate-pulse"
                }`}
              />
              Live preview{preview?.command ? ` · ${preview.command}` : " · starting…"}
            </span>
            {preview?.port && <span className="text-subtle shrink-0">port {preview.port}</span>}
          </div>
          <div className="relative w-full h-[640px] bg-white">
            {preview?.url && (
              <iframe
                ref={iframeRef}
                src={preview.url}
                onLoad={handleIframeLoad}
                className="w-full h-full"
                title="Live preview"
              />
            )}
            {(previewLoading || iframeLoading || !preview?.url) && (
              <PreviewLoadingOverlay starting={!preview?.url} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Themed loading state shown over the preview area while the dev server boots
// (`starting`) or the iframe is compiling/navigating to a page.
function PreviewLoadingOverlay({ starting }: { starting: boolean }) {
  return (
    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-surface/95 backdrop-blur-sm anim-fade-in">
      {/* Pulsing brand orb with an orbiting spinner ring */}
      <div className="relative w-14 h-14 flex items-center justify-center">
        <span className="absolute inset-0 rounded-full bg-brand/20 animate-ping" />
        <span className="absolute inset-0 rounded-full border-2 border-brand/60 border-t-transparent animate-spin" />
        <svg className="w-6 h-6 text-brand relative" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
          <path strokeLinecap="round" strokeLinejoin="round"
            d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2" />
        </svg>
      </div>
      <div className="text-center space-y-1 px-6">
        <div className="text-sm font-medium text-fg">
          {starting ? "Starting dev server…" : "Compiling page…"}
        </div>
        <div className="text-[11px] text-subtle max-w-xs mx-auto leading-relaxed">
          {starting
            ? "Booting the PR branch on webpack. The first build of a large site can take a little while."
            : "First visit to a route compiles on demand — it’s cached and fast after this."}
        </div>
      </div>
      {/* Shimmer skeleton bars to convey progress */}
      <div className="w-48 space-y-2 mt-1">
        <div className="h-2 rounded-full bg-elevated overflow-hidden">
          <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-transparent via-brand/70 to-transparent animate-[shimmer_1.4s_ease-in-out_infinite]" />
        </div>
        <div className="h-2 w-2/3 mx-auto rounded-full bg-elevated overflow-hidden">
          <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-transparent via-brand/50 to-transparent animate-[shimmer_1.4s_ease-in-out_infinite]" />
        </div>
      </div>
    </div>
  );
}

function PreviewControls({
  preview,
  resolved,
  activeTarget,
  onOpenRoute,
  onPreviewComponent,
  onReload,
  onStop,
  onRecheck,
}: {
  preview: PreviewResponse;
  resolved: ResolveResult | null;
  activeTarget: string | null;
  onOpenRoute: (route: string, label: string) => void;
  onPreviewComponent: (comp: ResolvedComponent) => void;
  onReload: () => void;
  onStop: () => void;
  onRecheck: () => void;
}) {
  const componentsWithPreview = resolved?.components.filter((c) => c.sampleBlocks?.length) || [];
  const hasPreviewPage = resolved?.hasComponentPreviewPage;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <a
          href={preview.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1 text-center py-2 rounded-lg bg-surface-2 hover:bg-elevated text-brand text-xs font-mono font-medium transition-colors duration-200 truncate inline-flex items-center justify-center gap-1.5 cursor-pointer"
        >
          {preview.url}
          <svg className="w-3 h-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
          </svg>
        </a>
        <button onClick={onReload} className="btn-secondary px-3 py-2 text-xs" title="Reload" aria-label="Reload">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
        </button>
        <button onClick={onStop} className="btn-danger px-3 py-2 text-xs inline-flex items-center gap-1.5">
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
            <rect x="6" y="6" width="12" height="12" rx="1.5" strokeLinejoin="round" />
          </svg>
          Stop
        </button>
      </div>

      {/* Changed components → isolated preview on /components */}
      {componentsWithPreview.length > 0 && hasPreviewPage && (
        <div>
          <div className="text-[11px] uppercase tracking-wide text-subtle mb-1.5">
            Changed components ({componentsWithPreview.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {componentsWithPreview.map((c) => (
              <button
                key={c.name}
                onClick={() => onPreviewComponent(c)}
                className={`chip font-mono
                  ${activeTarget === `component:${c.name}`
                    ? "bg-brand-soft border-brand/40 text-brand"
                    : "border-line text-muted hover:text-fg hover:bg-elevated"}`}
                title={`Preview ${c.name} in isolation (used on ${c.pageSlugs.length} page${c.pageSlugs.length === 1 ? "" : "s"})`}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Affected pages → open the real route */}
      {resolved && resolved.routes.length > 0 && (
        <div>
          <div className="text-[11px] uppercase tracking-wide text-subtle mb-1.5">
            Affected pages ({resolved.routes.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => onOpenRoute("/", "home")}
              className={`chip font-mono
                ${activeTarget === "home"
                  ? "bg-brand-soft border-brand/40 text-brand"
                  : "border-line text-muted hover:text-fg hover:bg-elevated"}`}
            >
              / (home)
            </button>
            {resolved.routes.map((r) => (
              <button
                key={r.route}
                onClick={() => onOpenRoute(r.route, r.route)}
                className={`chip font-mono
                  ${activeTarget === r.route
                    ? "bg-brand-soft border-brand/40 text-brand"
                    : "border-line text-muted hover:text-fg hover:bg-elevated"}`}
                title={r.title ? `${r.title} (${r.source})` : r.source}
              >
                {r.route}
              </button>
            ))}
          </div>
        </div>
      )}

      {resolved?.affectsAllDynamicPages && (
        <div className="text-[11px] text-warning">
          This change affects the builder/dynamic-page renderer — it impacts many pages.
        </div>
      )}

      {resolved && resolved.routes.length === 0 && componentsWithPreview.length === 0 && (
        <div className="text-[11px] text-subtle space-y-1.5">
          <div>Couldn&apos;t map the changed files to specific pages yet.</div>
          <button
            onClick={onRecheck}
            className="text-brand hover:text-brand-hover underline transition-colors duration-200 cursor-pointer"
          >
            Re-check now
          </button>
          <span> (run after the dev server has pulled CMS content), or use the homepage link above to browse.</span>
        </div>
      )}
    </div>
  );
}

function FolderIcon() {
  return (
    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
      <path d="M8 5.14v13.72a1 1 0 001.5.86l11-6.86a1 1 0 000-1.72l-11-6.86A1 1 0 008 5.14z" />
    </svg>
  );
}

function BranchIcon() {
  return (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"
      strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
      <line x1="6" y1="3" x2="6" y2="15" />
      <circle cx="18" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M18 9a9 9 0 01-9 9" />
    </svg>
  );
}

function FolderBrowser({
  listing,
  busy,
  error,
  onNavigate,
  onSelect,
  onClose,
}: {
  listing: DirListing | null;
  busy: boolean;
  error: string | null;
  onNavigate: (dir?: string) => void;
  onSelect: (dir: string) => void;
  onClose: () => void;
}) {
  return (
    <div className="border border-line-soft rounded-lg bg-bg overflow-hidden">
      <div className="px-3 py-2 border-b border-line-soft flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            onClick={() => listing?.parent && onNavigate(listing.parent)}
            disabled={busy || !listing?.parent}
            className="btn-secondary px-2 py-1 text-xs disabled:opacity-40 shrink-0"
            title="Up one level"
            aria-label="Up one level"
          >
            ↑
          </button>
          <code className="text-[11px] text-muted font-mono truncate" title={listing?.path}>
            {listing?.path || "…"}
          </code>
        </div>
        <button onClick={onClose} className="btn-secondary px-2 py-1 text-xs shrink-0" aria-label="Close">
          ✕
        </button>
      </div>

      <div className="max-h-56 overflow-auto">
        {busy ? (
          <div className="flex items-center gap-2 text-xs text-muted p-3">
            <Spinner /> Loading…
          </div>
        ) : error ? (
          <div className="text-xs text-danger p-3 font-mono whitespace-pre-wrap">{error}</div>
        ) : listing && listing.entries.length > 0 ? (
          <ul className="divide-y divide-line-soft">
            {listing.entries.map((e) => (
              <li key={e.path} className="flex items-center justify-between gap-2 px-3 py-1.5 hover:bg-elevated">
                <button
                  onClick={() => onNavigate(e.path)}
                  className="flex items-center gap-2 min-w-0 text-left flex-1 cursor-pointer"
                  title={`Open ${e.name}`}
                >
                  <span className={e.isRepo ? "text-brand" : "text-subtle"}><FolderIcon /></span>
                  <span className="text-xs text-fg truncate font-mono">{e.name}</span>
                  {e.isRepo && <span className="chip text-[10px] border-brand/40 text-brand shrink-0">git</span>}
                </button>
                <button
                  onClick={() => onSelect(e.path)}
                  className="text-[11px] text-brand hover:text-brand-hover underline transition-colors duration-200 cursor-pointer shrink-0"
                >
                  Use this
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="text-xs text-subtle p-3">No subfolders here.</div>
        )}
      </div>

      <div className="px-3 py-2 border-t border-line-soft flex items-center justify-between gap-2">
        <span className="text-[10px] text-subtle">
          Pick the repo folder (or a folder to scan inside).
        </span>
        <button
          onClick={() => listing && onSelect(listing.path)}
          disabled={busy || !listing}
          className="btn-primary px-3 py-1.5 text-xs disabled:opacity-50 shrink-0"
        >
          Scan this folder
        </button>
      </div>
    </div>
  );
}

function Spinner() {
  return (
    <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  );
}
