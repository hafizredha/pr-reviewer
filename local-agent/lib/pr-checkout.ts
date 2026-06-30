import { run } from "./command-runner";
import type { LogFn } from "./env-setup";

export interface CheckoutResult {
  success: boolean;
  branch: string;
  previousBranch?: string;
  error?: string;
}

export async function checkoutPRBranch(
  repoPath: string,
  headRef: string,
  headSha: string,
  prOwner: string,
  repoOwner: string,
  log: LogFn
): Promise<CheckoutResult> {
  log(`Checking out PR branch: ${headRef}`);

  // Get current branch
  const currentResult = await run("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
    cwd: repoPath,
  });
  const previousBranch = currentResult.stdout.trim();

  // Fetch all remotes to ensure we have the latest refs
  log("Fetching all remotes...");
  await run("git", ["fetch", "--all"], { cwd: repoPath, timeout: 60000 });

  // Check if branch already exists locally
  const branchResult = await run("git", ["branch", "--list", headRef], { cwd: repoPath });
  const branchExists = branchResult.stdout.trim().length > 0;

  if (branchExists) {
    // Branch exists — checkout and reset to remote
    log(`Branch ${headRef} exists locally — checking out and updating...`);
    const checkoutResult = await run("git", ["checkout", headRef], { cwd: repoPath });
    if (!checkoutResult.success) {
      return {
        success: false,
        branch: headRef,
        error: `Failed to checkout ${headRef}: ${checkoutResult.stderr}`,
      };
    }

    // Try to update from origin
    const pullResult = await run("git", ["reset", "--hard", `origin/${headRef}`], {
      cwd: repoPath,
    });
    if (!pullResult.success) {
      // Try tracking from fork if PR is from a fork
      if (prOwner !== repoOwner) {
        log(`PR is from fork ${prOwner} — trying to fetch from fork...`);
        await fetchFromFork(repoPath, prOwner, headRef, log);
      }
    }
  } else {
    // Branch doesn't exist — try to track from origin first
    log(`Checking out new branch ${headRef} from origin...`);
    const trackResult = await run(
      "git",
      ["checkout", "-b", headRef, `origin/${headRef}`],
      { cwd: repoPath }
    );

    if (!trackResult.success) {
      // Try fetching from fork if PR is from a different owner
      if (prOwner !== repoOwner) {
        log(`Trying to fetch from fork owner ${prOwner}...`);
        const fetched = await fetchFromFork(repoPath, prOwner, headRef, log);
        if (!fetched) {
          return {
            success: false,
            branch: headRef,
            error: `Could not find branch ${headRef} in origin or fork`,
          };
        }
      } else {
        // Try to checkout by SHA
        log(`Trying to checkout by SHA ${headSha.slice(0, 8)}...`);
        const shaResult = await run("git", ["checkout", headSha], { cwd: repoPath });
        if (!shaResult.success) {
          return {
            success: false,
            branch: headRef,
            error: `Failed to checkout branch: ${shaResult.stderr}`,
          };
        }
      }
    }
  }

  // Verify we're on the right commit
  const verifyResult = await run("git", ["rev-parse", "--short", "HEAD"], { cwd: repoPath });
  log(`Now at commit ${verifyResult.stdout.trim()} (${headRef})`);

  return {
    success: true,
    branch: headRef,
    previousBranch,
  };
}

async function fetchFromFork(
  repoPath: string,
  forkOwner: string,
  branch: string,
  log: LogFn
): Promise<boolean> {
  // Get the current origin URL to build fork URL
  const originResult = await run("git", ["remote", "get-url", "origin"], { cwd: repoPath });
  if (!originResult.success) return false;

  const originUrl = originResult.stdout.trim();
  // Replace owner in URL
  const forkUrl = originUrl.replace(/github\.com[:/][^/]+\//, `github.com/${forkOwner}/`);

  const remoteName = `fork-${forkOwner}`;

  // Add fork remote if not already present
  await run("git", ["remote", "add", remoteName, forkUrl], { cwd: repoPath });

  log(`Fetching from fork remote ${forkUrl}...`);
  const fetchResult = await run("git", ["fetch", remoteName, branch], {
    cwd: repoPath,
    timeout: 60000,
  });

  if (!fetchResult.success) {
    await run("git", ["remote", "remove", remoteName], { cwd: repoPath });
    return false;
  }

  // Checkout from fork remote
  const checkoutResult = await run(
    "git",
    ["checkout", "-b", branch, `${remoteName}/${branch}`],
    { cwd: repoPath }
  );

  return checkoutResult.success;
}

export async function getCurrentBranch(repoPath: string): Promise<string> {
  const result = await run("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: repoPath });
  return result.stdout.trim();
}
