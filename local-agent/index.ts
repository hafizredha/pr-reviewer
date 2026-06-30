import "./lib/load-env"; // must be first — loads ../.env.local into process.env
import express from "express";
import cors from "cors";
import { WebSocketServer, WebSocket } from "ws";
import http from "http";
import path from "path";
import fs from "fs";

import { findLocalRepo, findLocalRepoIn, listDirectories, getScanDirectories } from "./lib/repo-matcher";
import { setupExistingRepo, cloneRepo, refreshSourceflowContent } from "./lib/env-setup";
import { checkoutPRBranch } from "./lib/pr-checkout";
import { run, isSafeCommand } from "./lib/command-runner";
import { startPreview, stopPreview, getPreviewState } from "./lib/preview-server";
import { resolveRoutes } from "./lib/route-resolver";

const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3001;

const app = express();
app.use(cors());
app.use(express.json({ limit: "10mb" }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

// Active WebSocket clients
const clients = new Set<WebSocket>();
wss.on("connection", (ws) => {
  clients.add(ws);
  ws.on("close", () => clients.delete(ws));
  ws.send(JSON.stringify({ type: "info", text: "Connected to PR Reviewer agent" }));
});

function broadcast(text: string, type: "info" | "success" | "error" | "command" = "info") {
  const msg = JSON.stringify({ type, text });
  clients.forEach((ws) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(msg);
  });
}

function log(text: string, isError = false) {
  console.log(isError ? `[ERR] ${text}` : `[LOG] ${text}`);
  broadcast(text, isError ? "error" : "info");
}

// ─── Health ────────────────────────────────────────────────────────────────

app.get("/health", (_, res) => {
  res.json({
    status: "ok",
    version: "1.0.0",
    pid: process.pid,
    scanDirs: getScanDirectories(),
  });
});

// ─── Scan for local repos ──────────────────────────────────────────────────

app.post("/scan-repos", async (req, res) => {
  const { owner, repo, scanDir } = req.body as {
    owner: string;
    repo: string;
    scanDir?: string;
  };
  if (!owner || !repo) {
    res.status(400).json({ error: "owner and repo are required" });
    return;
  }

  try {
    const where = scanDir ? ` in ${scanDir}` : "";
    log(`Scanning for local repo: ${owner}/${repo}${where}`);
    const localPath = scanDir
      ? await findLocalRepoIn(scanDir, owner, repo)
      : await findLocalRepo(owner, repo);

    if (localPath) {
      log(`Found local repo at: ${localPath}`);
      res.json({ found: true, path: localPath });
    } else {
      log(`Local repo not found for ${owner}/${repo}${where}`);
      res.json({
        found: false,
        path: null,
        scanDirs: scanDir ? [scanDir] : getScanDirectories(),
      });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log(`Error scanning repos: ${message}`, true);
    res.status(500).json({ error: message });
  }
});

// ─── Browse local folders (for the UI folder picker) ─────────────────────────

app.post("/list-dirs", (req, res) => {
  const { dir } = req.body as { dir?: string };
  const target = dir && dir.trim() ? dir : process.env.HOME || "/";

  if (!fs.existsSync(target)) {
    res.status(400).json({ error: `Directory does not exist: ${target}` });
    return;
  }

  try {
    res.json(listDirectories(target));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: message });
  }
});

// ─── Setup repo (clone or pull) ────────────────────────────────────────────

app.post("/setup-repo", async (req, res) => {
  const { owner, repo, cloneUrl, targetDir, baseBranch } = req.body;

  if (!owner || !repo || !cloneUrl) {
    res.status(400).json({ error: "owner, repo, and cloneUrl are required" });
    return;
  }

  try {
    log(`Setting up repo: ${owner}/${repo}`);

    // Check if repo already exists locally
    const existingPath = await findLocalRepo(owner, repo);

    if (existingPath) {
      log(`Repo found at ${existingPath} — updating...`);
      const result = await setupExistingRepo(existingPath, baseBranch || "main", log);
      res.json(result);
    } else {
      // Clone into targetDir or default location
      const defaultDir = path.join(
        process.env.HOME || "",
        "Projects",
        repo
      );
      const repoDir = targetDir || defaultDir;

      log(`Cloning ${cloneUrl} to ${repoDir}...`);
      const result = await cloneRepo(cloneUrl, repoDir, repo, log);
      res.json(result);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log(`Setup failed: ${message}`, true);
    res.status(500).json({ error: message });
  }
});

// ─── Checkout PR branch ────────────────────────────────────────────────────

app.post("/checkout-pr", async (req, res) => {
  const { repoPath, headRef, headSha, prOwner, repoOwner } = req.body;

  if (!repoPath || !headRef) {
    res.status(400).json({ error: "repoPath and headRef are required" });
    return;
  }

  if (!fs.existsSync(repoPath)) {
    res.status(400).json({ error: `Repository path does not exist: ${repoPath}` });
    return;
  }

  try {
    const result = await checkoutPRBranch(
      repoPath,
      headRef,
      headSha || "",
      prOwner || repoOwner,
      repoOwner,
      log
    );

    if (result.success) {
      log(`Successfully checked out ${headRef}`, false);
      broadcast(`Checked out branch: ${headRef}`, "success");
      // Existing repo: pull latest CMS content (reset), or init if first time.
      // This ensures .sourceflow/ is present before route resolution + preview.
      await refreshSourceflowContent(repoPath, log);
    } else {
      log(`Failed to checkout: ${result.error}`, true);
    }

    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log(`Checkout failed: ${message}`, true);
    res.status(500).json({ error: message });
  }
});

// ─── Run safe commands ─────────────────────────────────────────────────────

app.post("/run-commands", async (req, res) => {
  const { repoPath, commands } = req.body as {
    repoPath: string;
    commands: string[];
  };

  if (!repoPath || !Array.isArray(commands)) {
    res.status(400).json({ error: "repoPath and commands[] are required" });
    return;
  }

  if (!fs.existsSync(repoPath)) {
    res.status(400).json({ error: `Path does not exist: ${repoPath}` });
    return;
  }

  // Safety check — only allow safe commands
  const blocked = commands.filter((c) => !isSafeCommand(c));
  if (blocked.length > 0) {
    res.status(403).json({
      error: "One or more commands are not allowed",
      blocked,
    });
    return;
  }

  const results: Array<{ command: string; success: boolean; output: string }> = [];

  for (const command of commands) {
    log(`$ ${command}`, false);
    broadcast(`$ ${command}`, "command");

    const [cmd, ...args] = command.split(" ");
    const result = await run(cmd, args, {
      cwd: repoPath,
      onLog: (line, isErr) => {
        broadcast(line, isErr ? "error" : "info");
      },
    });

    results.push({
      command,
      success: result.success,
      output: result.stdout + (result.stderr ? `\nSTDERR: ${result.stderr}` : ""),
    });

    if (!result.success) {
      log(`Command failed: ${command}`, true);
    }
  }

  const allSuccess = results.every((r) => r.success);
  broadcast(allSuccess ? "All commands completed successfully" : "Some commands failed", allSuccess ? "success" : "error");

  res.json({ success: allSuccess, results });
});

// ─── Get status ────────────────────────────────────────────────────────────

app.get("/get-status", async (req, res) => {
  const { repoPath } = req.query;

  if (!repoPath || typeof repoPath !== "string") {
    res.status(400).json({ error: "repoPath query parameter is required" });
    return;
  }

  if (!fs.existsSync(repoPath)) {
    res.json({ exists: false });
    return;
  }

  try {
    const [branchResult, statusResult, logResult] = await Promise.all([
      run("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: repoPath }),
      run("git", ["status", "--short"], { cwd: repoPath }),
      run("git", ["log", "--oneline", "-5"], { cwd: repoPath }),
    ]);

    res.json({
      exists: true,
      path: repoPath,
      branch: branchResult.stdout.trim(),
      status: statusResult.stdout.trim(),
      recentCommits: logResult.stdout.trim().split("\n").filter(Boolean),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: message });
  }
});

// ─── Resolve which pages a PR's changed files affect ─────────────────────────

app.post("/resolve-routes", (req, res) => {
  const { repoPath, files } = req.body as { repoPath: string; files: string[] };

  if (!repoPath || !Array.isArray(files)) {
    res.status(400).json({ error: "repoPath and files[] are required" });
    return;
  }
  if (!fs.existsSync(repoPath)) {
    res.status(400).json({ error: `Path does not exist: ${repoPath}` });
    return;
  }

  try {
    const result = resolveRoutes(repoPath, files);
    log(
      `Resolved ${result.routes.length} route(s) and ${result.components.length} component(s) for ${files.length} changed file(s)`
    );
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log(`Route resolution failed: ${message}`, true);
    res.status(500).json({ error: message });
  }
});

// ─── Preview server (npm run dev) ────────────────────────────────────────────

app.post("/start-preview", async (req, res) => {
  const { repoPath, command, preferWebpack } = req.body as {
    repoPath: string;
    command?: string;
    preferWebpack?: boolean;
  };

  if (!repoPath) {
    res.status(400).json({ error: "repoPath is required" });
    return;
  }
  if (!fs.existsSync(repoPath)) {
    res.status(400).json({ error: `Path does not exist: ${repoPath}` });
    return;
  }

  try {
    log(`Launching preview server for ${repoPath}${command ? ` (custom: ${command})` : ""}`);
    const result = await startPreview(repoPath, log, { command, preferWebpack });
    if (result.success) {
      broadcast(`Preview running at ${result.url}`, "success");
    } else {
      log(`Preview start issue: ${result.error}`, true);
    }
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log(`Preview failed: ${message}`, true);
    res.status(500).json({ error: message });
  }
});

app.post("/stop-preview", async (_req, res) => {
  try {
    await stopPreview();
    broadcast("Preview server stopped", "info");
    res.json({ success: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: message });
  }
});

app.get("/preview-status", (_req, res) => {
  res.json(getPreviewState());
});

// ─── Start server ──────────────────────────────────────────────────────────

server.listen(PORT, () => {
  console.log(`\n PR Reviewer Local Agent`);
  console.log(`  HTTP: http://localhost:${PORT}`);
  console.log(`  WS:   ws://localhost:${PORT}/ws`);
  console.log(`  Scan dirs: ${getScanDirectories().join(", ")}\n`);
});

async function shutdown() {
  console.log("Shutting down...");
  await stopPreview();
  server.close(() => process.exit(0));
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
