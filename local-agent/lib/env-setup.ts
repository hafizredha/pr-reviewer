import path from "path";
import fs from "fs";
import os from "os";
import { run } from "./command-runner";

export type LogFn = (text: string, isError?: boolean) => void;

// SourceFlow repos depend on private @sourceflow-uk/* packages hosted on
// GitHub Packages (npm.pkg.github.com). A fresh clone's committed .npmrc has
// the registry mapping but no token, so `npm install` 401s. We ensure the
// auth line exists in the system ~/.npmrc (the location the repos instruct),
// using GITHUB_TOKEN. We never write tokens into the tracked repo .npmrc.
function ensureGithubPackagesAuth(repoPath: string, log: LogFn) {
  // Only act if this repo actually uses the private scope.
  const repoNpmrc = path.join(repoPath, ".npmrc");
  const pkgPath = path.join(repoPath, "package.json");
  let usesScope = false;
  try {
    if (fs.existsSync(repoNpmrc) && fs.readFileSync(repoNpmrc, "utf8").includes("@sourceflow-uk")) {
      usesScope = true;
    } else if (fs.existsSync(pkgPath) && fs.readFileSync(pkgPath, "utf8").includes("@sourceflow-uk/")) {
      usesScope = true;
    }
  } catch {
    /* ignore */
  }
  if (!usesScope) return;

  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    log(
      "Repo uses private @sourceflow-uk packages but GITHUB_TOKEN is not set — npm install will likely 401.",
      true
    );
    return;
  }

  const npmrcPath = path.join(os.homedir(), ".npmrc");
  let content = "";
  if (fs.existsSync(npmrcPath)) content = fs.readFileSync(npmrcPath, "utf8");
  const lines = content.split("\n");

  const additions: string[] = [];
  if (!lines.some((l) => l.trim().startsWith("@sourceflow-uk:registry="))) {
    additions.push("@sourceflow-uk:registry=https://npm.pkg.github.com/sourceflow-uk");
  }
  // Don't clobber an existing token the user may have set; only add if missing.
  if (!lines.some((l) => l.trim().startsWith("//npm.pkg.github.com/:_authToken="))) {
    additions.push(`//npm.pkg.github.com/:_authToken=${token}`);
  }

  if (additions.length) {
    const next = (content.trimEnd() + "\n" + additions.join("\n") + "\n").replace(/^\n+/, "");
    fs.writeFileSync(npmrcPath, next, { mode: 0o600 });
    log("Configured GitHub Packages auth for @sourceflow-uk in ~/.npmrc");
  } else {
    log("GitHub Packages auth already present in ~/.npmrc");
  }
}

export interface SetupResult {
  success: boolean;
  repoPath: string;
  action: "cloned" | "pulled" | "already_clean";
  error?: string;
}

export async function setupExistingRepo(
  repoPath: string,
  baseBranch: string,
  log: LogFn
): Promise<SetupResult> {
  log(`Setting up existing repo at ${repoPath}`);

  // Check for uncommitted changes
  const statusResult = await run("git", ["status", "--porcelain"], { cwd: repoPath });
  const hasChanges = statusResult.stdout.trim().length > 0;

  if (hasChanges) {
    log("Stashing uncommitted changes...");
    const stashResult = await run("git", ["stash", "--include-untracked"], { cwd: repoPath });
    if (!stashResult.success) {
      log(`Warning: Could not stash changes: ${stashResult.stderr}`, true);
    }
  }

  // Fetch all remotes
  log("Fetching remote refs...");
  const fetchResult = await run("git", ["fetch", "--all", "--prune"], {
    cwd: repoPath,
    timeout: 60000,
  });
  if (!fetchResult.success) {
    log(`Warning: Fetch had errors: ${fetchResult.stderr}`, true);
  }

  // Note: we deliberately do NOT run `sourceflow reset` here. It pulls fresh
  // CMS content (needs an API token, mutates local content) and isn't required
  // to preview code changes — dynamic_pages.json ships with the repo.

  return {
    success: true,
    repoPath,
    action: "pulled",
  };
}

export async function cloneRepo(
  cloneUrl: string,
  targetDir: string,
  projectName: string,
  log: LogFn
): Promise<SetupResult> {
  log(`Cloning ${cloneUrl} into ${targetDir}`);

  // Check if parent directory exists
  const parentDir = path.dirname(targetDir);
  if (!fs.existsSync(parentDir)) {
    log(`Creating directory ${parentDir}`);
    fs.mkdirSync(parentDir, { recursive: true });
  }

  if (fs.existsSync(targetDir)) {
    log(`Directory ${targetDir} already exists — skipping clone`);
    return { success: true, repoPath: targetDir, action: "already_clean" };
  }

  // Plain git clone. The `sourceflow` CLI binary only exists inside the repo's
  // node_modules after install, so we clone normally and run `sourceflow init`
  // AFTER npm install (below).
  log(`Running: git clone ${cloneUrl} ${projectName}`);
  const cloneResult = await run("git", ["clone", cloneUrl, projectName], {
    cwd: parentDir,
    timeout: 300000,
  });
  if (!cloneResult.success) {
    throw new Error(`git clone failed: ${cloneResult.stderr}`);
  }

  // Install dependencies if package.json exists
  if (fs.existsSync(path.join(targetDir, "package.json"))) {
    ensureGithubPackagesAuth(targetDir, log);
    log("Installing dependencies...");
    const installResult = await run("npm", ["install"], {
      cwd: targetDir,
      timeout: 300000,
      onLog: (line, isErr) => log(line, isErr),
    });
    if (!installResult.success) {
      log(`Warning: npm install had errors: ${installResult.stderr}`, true);
    }

    // SourceFlow projects need CMS content pulled before the dev server (and
    // route resolution) can work. The `sourceflow` binary is now installed, so
    // run `npx sourceflow init <name>` right after install — this creates the
    // .sourceflow/ folder (dynamic_pages.json, fonts, etc.).
    if (usesSourceflow(targetDir)) {
      log(`Detected SourceFlow project — running: npx sourceflow init ${projectName}`);
      const initResult = await run("npx", ["sourceflow", "init", projectName], {
        cwd: targetDir,
        timeout: 300000,
        onLog: (line, isErr) => log(line, isErr),
      });
      if (!initResult.success) {
        log(`Warning: sourceflow init had errors: ${initResult.stderr}`, true);
      } else if (fs.existsSync(path.join(targetDir, ".sourceflow"))) {
        log("SourceFlow content pulled (.sourceflow/ created).");
      }
    }
  }

  return {
    success: true,
    repoPath: targetDir,
    action: "cloned",
  };
}

// A project uses SourceFlow if it depends on @sourceflow-uk/* packages.
function usesSourceflow(repoPath: string): boolean {
  try {
    return fs
      .readFileSync(path.join(repoPath, "package.json"), "utf8")
      .includes("@sourceflow-uk/");
  } catch {
    return false;
  }
}

// For an EXISTING SourceFlow checkout: pull the latest CMS data so the dev
// server and route resolution see current content.
//   - if .sourceflow/ already exists  → `npx sourceflow reset` (refresh latest)
//   - else                            → `npx sourceflow init <name>` (first pull)
// Best-effort: failures are logged, not fatal (preview has its own fallback).
export async function refreshSourceflowContent(repoPath: string, log: LogFn): Promise<void> {
  if (!usesSourceflow(repoPath)) return;

  const hasContent = fs.existsSync(path.join(repoPath, ".sourceflow", "config.json"));
  const onLog = (line: string, isErr?: boolean) => log(line, isErr);

  if (hasContent) {
    log("Refreshing SourceFlow CMS content: npx sourceflow reset");
    const r = await run("npx", ["sourceflow", "reset"], { cwd: repoPath, timeout: 300000, onLog });
    if (r.success) return;
    log(`sourceflow reset failed (${r.stderr.slice(0, 200)}) — trying init...`, true);
  }

  const name = path.basename(repoPath);
  log(`Pulling SourceFlow content: npx sourceflow init ${name}`);
  const init = await run("npx", ["sourceflow", "init", name], {
    cwd: repoPath,
    timeout: 300000,
    onLog,
  });
  if (!init.success) {
    log(`sourceflow init had errors: ${init.stderr.slice(0, 200)}`, true);
  }
}
