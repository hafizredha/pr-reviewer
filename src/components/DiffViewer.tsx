"use client";

import { useState } from "react";
import type { GitHubFile } from "@/lib/types";

interface DiffViewerProps {
  files: GitHubFile[];
}

type DiffLine =
  | { type: "header"; content: string }
  | { type: "add"; content: string; lineNum: number }
  | { type: "remove"; content: string; lineNum: number }
  | { type: "context"; content: string; lineNum: number };

function parsePatch(patch: string): DiffLine[] {
  const lines = patch.split("\n");
  const result: DiffLine[] = [];
  let addLine = 0;
  let removeLine = 0;

  for (const line of lines) {
    if (line.startsWith("@@")) {
      result.push({ type: "header", content: line });
      // Parse @@ -a,b +c,d @@
      const m = line.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (m) {
        removeLine = parseInt(m[1]);
        addLine = parseInt(m[2]);
      }
    } else if (line.startsWith("+")) {
      result.push({ type: "add", content: line.slice(1), lineNum: addLine++ });
    } else if (line.startsWith("-")) {
      result.push({ type: "remove", content: line.slice(1), lineNum: removeLine++ });
    } else {
      result.push({ type: "context", content: line.slice(1), lineNum: addLine });
      addLine++;
      removeLine++;
    }
  }

  return result;
}

// A single aligned row for the side-by-side view.
type SplitRow = {
  left?: { content: string; lineNum: number };
  right?: { content: string; lineNum: number };
  header?: string;
};

// Convert a flat diff into aligned before/after rows. Consecutive
// removes are paired with consecutive adds so a modified line shows
// old-on-left / new-on-right; context lines appear on both sides.
function buildSplitRows(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.type === "header") {
      rows.push({ header: line.content });
      i++;
      continue;
    }

    if (line.type === "context") {
      rows.push({
        left: { content: line.content, lineNum: line.lineNum },
        right: { content: line.content, lineNum: line.lineNum },
      });
      i++;
      continue;
    }

    // Gather a run of removes followed by a run of adds, then zip them.
    type LineWithNum = Extract<DiffLine, { lineNum: number }>;
    const removes: LineWithNum[] = [];
    const adds: LineWithNum[] = [];
    while (i < lines.length) {
      const l = lines[i];
      if (l.type !== "remove") break;
      removes.push(l);
      i++;
    }
    while (i < lines.length) {
      const l = lines[i];
      if (l.type !== "add") break;
      adds.push(l);
      i++;
    }

    const max = Math.max(removes.length, adds.length);
    for (let j = 0; j < max; j++) {
      const r = removes[j];
      const a = adds[j];
      rows.push({
        left: r ? { content: r.content, lineNum: r.lineNum } : undefined,
        right: a ? { content: a.content, lineNum: a.lineNum } : undefined,
      });
    }
  }

  return rows;
}

function fileExtension(filename: string): string {
  return filename.split(".").pop() || "";
}

function StatusBadge({ status }: { status: GitHubFile["status"] }) {
  const styles: Record<string, string> = {
    added: "bg-accent/15 text-accent border-accent/30",
    removed: "bg-danger/15 text-danger border-danger/30",
    modified: "bg-warning/15 text-warning border-warning/30",
    renamed: "bg-info/15 text-info border-info/30",
    copied: "bg-info/15 text-info border-info/30",
    changed: "bg-warning/15 text-warning border-warning/30",
    unchanged: "bg-surface-2 text-muted border-line",
  };
  return (
    <span className={`chip font-mono ${styles[status] || styles.changed}`}>
      {status.charAt(0).toUpperCase()}
    </span>
  );
}

export default function DiffViewer({ files }: DiffViewerProps) {
  const [selectedFile, setSelectedFile] = useState<number>(0);
  const [expandedFiles, setExpandedFiles] = useState<Set<number>>(new Set([0]));
  const [viewMode, setViewMode] = useState<"inline" | "split">("split");

  const selected = files[selectedFile];
  const parsed = selected?.patch ? parsePatch(selected.patch) : [];
  const splitRows = selected?.patch ? buildSplitRows(parsed) : [];

  const toggleExpand = (idx: number) => {
    setExpandedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  return (
    <div className="card overflow-hidden p-0 anim-fade-up">
      <div className="p-4 border-b border-line-soft flex items-center justify-between">
        <h3 className="text-sm font-semibold text-fg">
          Files Changed
          <span className="ml-2 text-subtle font-normal font-mono">({files.length})</span>
        </h3>
        <div className="flex gap-1 bg-surface-2 rounded-lg p-0.5">
          {(["split", "inline"] as const).map((mode) => (
            <button
              key={mode}
              onClick={() => setViewMode(mode)}
              className={`cursor-pointer px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors duration-200
                ${viewMode === mode ? "bg-elevated text-fg" : "text-muted hover:text-fg"}`}
            >
              {mode === "split" ? "Before / After" : "Inline"}
            </button>
          ))}
        </div>
      </div>

      <div className="flex h-[600px]">
        {/* File list */}
        <div className="w-64 border-r border-line-soft overflow-y-auto shrink-0">
          {files.map((file, idx) => (
            <button
              key={file.filename}
              onClick={() => {
                setSelectedFile(idx);
                setExpandedFiles((prev) => new Set([...prev, idx]));
              }}
              className={`cursor-pointer w-full text-left px-3 py-2.5 border-b border-line-soft transition-colors duration-200
                flex items-start gap-2 text-xs
                ${selectedFile === idx
                  ? "bg-brand-soft border-l-2 border-l-brand"
                  : "hover:bg-elevated"
                }`}
            >
              <StatusBadge status={file.status} />
              <div className="flex-1 min-w-0">
                <div className="text-fg truncate font-mono">
                  {file.filename.split("/").pop()}
                </div>
                <div className="text-subtle truncate text-[10px] font-mono">
                  {file.filename.includes("/")
                    ? file.filename.substring(0, file.filename.lastIndexOf("/"))
                    : ""}
                </div>
                <div className="flex gap-2 mt-0.5 font-mono">
                  {file.additions > 0 && (
                    <span className="text-accent">+{file.additions}</span>
                  )}
                  {file.deletions > 0 && (
                    <span className="text-danger">-{file.deletions}</span>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>

        {/* Diff content */}
        <div className="flex-1 overflow-auto bg-bg">
          {selected ? (
            <div>
              <div className="sticky top-0 z-10 px-4 py-2 bg-surface border-b border-line-soft
                flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <StatusBadge status={selected.status} />
                  <span className="text-xs font-mono text-muted">{selected.filename}</span>
                  {selected.previous_filename && (
                    <span className="text-xs text-subtle font-mono">
                      (was {selected.previous_filename})
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 text-xs font-mono">
                  {selected.additions > 0 && (
                    <span className="text-accent">+{selected.additions}</span>
                  )}
                  {selected.deletions > 0 && (
                    <span className="text-danger">-{selected.deletions}</span>
                  )}
                  <a href={selected.blob_url} target="_blank" rel="noopener noreferrer"
                    className="cursor-pointer text-brand hover:text-brand-hover transition-colors duration-200 font-sans">
                    View file
                  </a>
                </div>
              </div>

              {selected.patch ? (
                viewMode === "split" ? (
                  <table className="w-full text-xs font-mono border-collapse table-fixed">
                    <thead className="sticky top-9 z-[5]">
                      <tr className="bg-surface text-[10px] uppercase tracking-wide text-subtle">
                        <td className="w-10 border-r border-line-soft" />
                        <td className="px-3 py-1 border-r border-line-soft">Before</td>
                        <td className="w-10 border-r border-line-soft" />
                        <td className="px-3 py-1">After</td>
                      </tr>
                    </thead>
                    <tbody>
                      {splitRows.map((row, i) => {
                        if (row.header !== undefined) {
                          return (
                            <tr key={i} className="bg-info/5">
                              <td colSpan={4} className="px-4 py-0.5 text-info">
                                {row.header}
                              </td>
                            </tr>
                          );
                        }
                        const isChange =
                          (row.left && !row.right) ||
                          (!row.left && row.right) ||
                          (row.left && row.right && row.left.content !== row.right.content);
                        return (
                          <tr key={i}>
                            {/* Left / before */}
                            <td className="w-10 px-2 py-0.5 text-right select-none border-r border-line-soft text-subtle align-top">
                              {row.left?.lineNum ?? ""}
                            </td>
                            <td
                              className={`px-3 py-0.5 align-top whitespace-pre-wrap break-all border-r border-line-soft ${
                                row.left && isChange ? "bg-danger/10 text-danger" : "text-muted"
                              }`}
                            >
                              {row.left?.content ?? ""}
                            </td>
                            {/* Right / after */}
                            <td className="w-10 px-2 py-0.5 text-right select-none border-r border-line-soft text-subtle align-top">
                              {row.right?.lineNum ?? ""}
                            </td>
                            <td
                              className={`px-3 py-0.5 align-top whitespace-pre-wrap break-all ${
                                row.right && isChange ? "bg-accent/10 text-accent" : "text-muted"
                              }`}
                            >
                              {row.right?.content ?? ""}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : (
                <table className="w-full text-xs font-mono border-collapse">
                  <tbody>
                    {parsed.map((line, i) => {
                      if (line.type === "header") {
                        return (
                          <tr key={i} className="bg-info/5">
                            <td className="w-8 px-2 py-0.5 text-subtle text-right select-none border-r border-line-soft" />
                            <td className="w-8 px-2 py-0.5 text-subtle text-right select-none border-r border-line-soft" />
                            <td className="px-4 py-0.5 text-info">{line.content}</td>
                          </tr>
                        );
                      }
                      if (line.type === "add") {
                        return (
                          <tr key={i} className="bg-accent/10 hover:bg-accent/15">
                            <td className="w-8 px-2 py-0.5 text-subtle text-right select-none border-r border-line-soft" />
                            <td className="w-8 px-2 py-0.5 text-accent text-right select-none border-r border-line-soft">
                              {line.lineNum}
                            </td>
                            <td className="px-4 py-0.5 text-accent">
                              <span className="text-accent mr-2">+</span>
                              {line.content}
                            </td>
                          </tr>
                        );
                      }
                      if (line.type === "remove") {
                        return (
                          <tr key={i} className="bg-danger/10 hover:bg-danger/15">
                            <td className="w-8 px-2 py-0.5 text-danger text-right select-none border-r border-line-soft">
                              {line.lineNum}
                            </td>
                            <td className="w-8 px-2 py-0.5 text-subtle text-right select-none border-r border-line-soft" />
                            <td className="px-4 py-0.5 text-danger">
                              <span className="text-danger mr-2">-</span>
                              {line.content}
                            </td>
                          </tr>
                        );
                      }
                      return (
                        <tr key={i} className="hover:bg-elevated/40">
                          <td className="w-8 px-2 py-0.5 text-subtle text-right select-none border-r border-line-soft">
                            {line.lineNum}
                          </td>
                          <td className="w-8 px-2 py-0.5 text-subtle text-right select-none border-r border-line-soft">
                            {line.lineNum}
                          </td>
                          <td className="px-4 py-0.5 text-muted">
                            <span className="text-subtle mr-2"> </span>
                            {line.content}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                )
              ) : (
                <div className="flex items-center justify-center h-40 text-subtle text-sm">
                  {selected.status === "added"
                    ? "New file — no diff available"
                    : "No diff available for this file"}
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-center h-full text-subtle text-sm">
              Select a file to view the diff
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
