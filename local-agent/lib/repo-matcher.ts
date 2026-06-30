import fs from "fs";
import path from "path";
import { run } from "./command-runner";

const DEFAULT_SCAN_DIRS = [
  path.join(process.env.HOME || "", "Projects"),
  path.join(process.env.HOME || "", "Work"),
  path.join(process.env.HOME || "", "Code"),
  path.join(process.env.HOME || "", "Dev"),
  path.join(process.env.HOME || "", "Desktop", "Projects"),
];

function getScanDirs(): string[] {
  const envDirs = process.env.REPO_SCAN_DIRS;
  if (envDirs) {
    return envDirs.split(",").map((d) => d.trim());
  }
  return DEFAULT_SCAN_DIRS;
}

async function getRepoRemote(repoPath: string): Promise<string | null> {
  try {
    const result = await run("git", ["remote", "get-url", "origin"], { cwd: repoPath, timeout: 5000 });
    if (result.success) {
      return result.stdout.trim();
    }
  } catch {
    // not a git repo or no remote
  }
  return null;
}

function normalizeRepoUrl(url: string): string {
  // Normalize ssh and https URLs to owner/repo format
  return url
    .replace(/^git@github\.com:/, "")
    .replace(/^https?:\/\/github\.com\//, "")
    .replace(/\.git$/, "")
    .toLowerCase()
    .trim();
}

function isGitRepo(dirPath: string): boolean {
  try {
    return fs.existsSync(path.join(dirPath, ".git"));
  } catch {
    return false;
  }
}

// Does this git repo's remote/dir-name match the target owner/repo?
async function repoMatches(
  fullPath: string,
  dirName: string,
  targetOwner: string,
  targetRepo: string
): Promise<boolean> {
  const remoteUrl = await getRepoRemote(fullPath);
  if (remoteUrl) {
    const normalized = normalizeRepoUrl(remoteUrl);
    const target = `${targetOwner}/${targetRepo}`.toLowerCase();
    if (normalized === target) return true;
    if (
      normalized.endsWith(`/${targetRepo.toLowerCase()}`) &&
      normalized.includes(targetOwner.toLowerCase())
    ) {
      return true;
    }
  }
  // Fallback: folder named like the repo.
  return dirName.toLowerCase() === targetRepo.toLowerCase();
}

async function scanDirectory(
  dirPath: string,
  targetOwner: string,
  targetRepo: string,
  depth = 0,
  maxDepth = 2
): Promise<string | null> {
  if (depth > maxDepth) return null;
  if (!fs.existsSync(dirPath)) return null;

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return null;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith(".")) continue;
    if (entry.name === "node_modules") continue;

    const fullPath = path.join(dirPath, entry.name);

    if (isGitRepo(fullPath)) {
      const remoteUrl = await getRepoRemote(fullPath);
      if (remoteUrl) {
        const normalized = normalizeRepoUrl(remoteUrl);
        const target = `${targetOwner}/${targetRepo}`.toLowerCase();
        if (normalized === target || normalized.endsWith(`/${targetRepo.toLowerCase()}`)) {
          // Verify owner if possible
          if (normalized.includes(targetOwner.toLowerCase())) {
            return fullPath;
          }
        }
      }

      // Also check by directory name as fallback
      if (entry.name.toLowerCase() === targetRepo.toLowerCase()) {
        const remoteUrl = await getRepoRemote(fullPath);
        if (remoteUrl) {
          const normalized = normalizeRepoUrl(remoteUrl);
          if (normalized.includes(targetOwner.toLowerCase())) {
            return fullPath;
          }
        }
      }
    } else if (depth < maxDepth) {
      const found = await scanDirectory(fullPath, targetOwner, targetRepo, depth + 1, maxDepth);
      if (found) return found;
    }
  }

  return null;
}

export async function findLocalRepo(owner: string, repo: string): Promise<string | null> {
  const scanDirs = getScanDirs();

  for (const dir of scanDirs) {
    const found = await scanDirectory(dir, owner, repo, 0, 2);
    if (found) return found;
  }

  return null;
}

export function getScanDirectories(): string[] {
  return getScanDirs();
}

// Scan a single user-chosen folder for the target repo. Accepts the folder
// itself being the repo (matched by remote or by folder name), otherwise walks
// its descendants like the default scan.
export async function findLocalRepoIn(
  baseDir: string,
  owner: string,
  repo: string
): Promise<string | null> {
  if (!fs.existsSync(baseDir)) return null;

  if (isGitRepo(baseDir)) {
    if (await repoMatches(baseDir, path.basename(baseDir), owner, repo)) {
      return baseDir;
    }
  }

  return scanDirectory(baseDir, owner, repo, 0, 2);
}

// List immediate subdirectories of a folder, for the UI folder browser.
// Read-only; skips hidden dirs and node_modules. Marks git repos.
export function listDirectories(dirPath: string): {
  path: string;
  parent: string | null;
  entries: { name: string; path: string; isRepo: boolean }[];
} {
  const resolved = path.resolve(dirPath);
  const parent = path.dirname(resolved);

  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(resolved, { withFileTypes: true });
  } catch {
    throw new Error(`Cannot read directory: ${resolved}`);
  }

  const dirs = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules")
    .map((e) => {
      const full = path.join(resolved, e.name);
      return { name: e.name, path: full, isRepo: isGitRepo(full) };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    path: resolved,
    parent: parent === resolved ? null : parent,
    entries: dirs,
  };
}
