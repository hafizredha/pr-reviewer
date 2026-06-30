import { spawn, ChildProcess } from "child_process";
import fs from "fs";
import path from "path";
import type { LogFn } from "./env-setup";
import { run, isSafeCommand } from "./command-runner";

// We manage a single preview dev server at a time. Starting a new one
// stops the previous. The process runs detached from request lifecycles —
// /start-preview returns as soon as we detect the URL (or times out).

export interface PreviewState {
  running: boolean;
  repoPath: string | null;
  url: string | null;
  port: number | null;
  command: string | null;
  startedAt: number | null;
  recentLogs: string[];
}

let child: ChildProcess | null = null;
let state: PreviewState = {
  running: false,
  repoPath: null,
  url: null,
  port: null,
  command: null,
  startedAt: null,
  recentLogs: [],
};

const MAX_LOG_LINES = 200;

function pushLog(line: string) {
  state.recentLogs.push(line);
  if (state.recentLogs.length > MAX_LOG_LINES) {
    state.recentLogs = state.recentLogs.slice(-MAX_LOG_LINES);
  }
}

// Pick the dev command from the repo's package.json. Prefer `dev`, then
// `start`. Only npm scripts are run — no arbitrary commands.
function resolveDevCommand(repoPath: string): { script: string; cmd: string; args: string[] } | null {
  const pkgPath = path.join(repoPath, "package.json");
  if (!fs.existsSync(pkgPath)) return null;

  let scripts: Record<string, string> = {};
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    scripts = pkg.scripts || {};
  } catch {
    return null;
  }

  const script = scripts.dev ? "dev" : scripts.start ? "start" : null;
  if (!script) return null;

  // Detect package manager by lockfile.
  let cmd = "npm";
  if (fs.existsSync(path.join(repoPath, "pnpm-lock.yaml"))) cmd = "pnpm";
  else if (fs.existsSync(path.join(repoPath, "yarn.lock"))) cmd = "yarn";

  const args = cmd === "npm" ? ["run", script] : [script];
  return { script, cmd, args };
}

// Next's installed major version. `next dev` defaults to Turbopack (and only
// then accepts the `--webpack` opt-out flag) from Next 16 onward; older
// Pages-Router SourceFlow sites use webpack already and reject `--webpack`.
function nextMajorVersion(repoPath: string): number | null {
  // Prefer the actually-installed version (survives caret ranges).
  for (const rel of ["node_modules/next/package.json", "package.json"]) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(repoPath, rel), "utf8"));
      const v =
        rel === "package.json"
          ? pkg.dependencies?.next || pkg.devDependencies?.next
          : pkg.version;
      const m = String(v || "").match(/(\d+)/);
      if (m) return parseInt(m[1]);
    } catch {
      /* try next candidate */
    }
  }
  return null;
}

// Build the dev step(s). Next 16's default Turbopack dev worker errors and
// reload-loops (Firefox) and can hang serving nothing at all (ERR_EMPTY_RESPONSE)
// for large SourceFlow sites, so by default we force `next dev --webpack`,
// preserving the project's setup steps (fonts, tailwind, etc.) by expanding an
// npm-run-all/run-s/run-p dev script. Only applied when Next defaults to
// Turbopack (>=16); older sites already use webpack and reject the flag.
function resolveDevSteps(repoPath: string, preferWebpack: boolean): ParsedStep[] | null {
  const resolved = resolveDevCommand(repoPath);
  if (!resolved) return null;
  const normal: ParsedStep[] = [{ cmd: resolved.cmd, args: resolved.args }];
  const major = nextMajorVersion(repoPath);
  if (!preferWebpack || major === null || major < 16) return normal;

  let scripts: Record<string, string> = {};
  try {
    scripts = JSON.parse(fs.readFileSync(path.join(repoPath, "package.json"), "utf8")).scripts || {};
  } catch {
    return normal;
  }
  const devCmd = scripts[resolved.script] || "";
  const isNextDev = (s: string) => /\bnext\s+dev\b/.test(s) || /\bnext-dev\b/.test(s);

  // dev = "npm-run-all A B C" / "run-s ..." / "run-p ..." → run each named
  // script, swapping the `next dev` one for `npx next dev --webpack`.
  const chain = devCmd.match(/(?:npm-run-all|run-s|run-p)\s+(.+)/);
  if (chain) {
    const names = chain[1].split(/\s+/).filter((t) => t && !t.startsWith("-"));
    const setup: ParsedStep[] = [];
    const server: ParsedStep[] = [];
    for (const n of names) {
      if (isNextDev(scripts[n] || "") || /next-?dev/i.test(n)) {
        server.push({ cmd: "npx", args: ["next", "dev", "--webpack"] });
      } else if (scripts[n]) {
        setup.push({ cmd: resolved.cmd, args: resolved.cmd === "npm" ? ["run", n] : [n] });
      }
    }
    if (server.length) return [...setup, ...server];
  }

  // dev is a direct `next dev ...` invocation.
  if (isNextDev(devCmd)) return [{ cmd: "npx", args: ["next", "dev", "--webpack"] }];

  // Couldn't safely force webpack — use the normal dev command.
  return normal;
}

// A SourceFlow project's dev server needs CMS content pulled first via
// `npx sourceflow init <name>`. The `.sourceflow/` dir is gitignored, so a
// fresh clone won't have it — detect by the @sourceflow-uk/* deps in
// package.json (which survive a clone), falling back to the dir if present.
function isSourceflowProject(repoPath: string): boolean {
  if (fs.existsSync(path.join(repoPath, ".sourceflow", "config.json"))) return true;
  try {
    const pkg = fs.readFileSync(path.join(repoPath, "package.json"), "utf8");
    return pkg.includes("@sourceflow-uk/");
  } catch {
    return false;
  }
}

// The project name `sourceflow init` expects — the subdomain of baseUrl
// (e.g. https://srx.sites.sourceflow.co.uk → "srx"). Falls back to the
// repo folder name, which matches the GitHub repo name in practice.
function sourceflowProjectName(repoPath: string): string {
  try {
    const cfg = JSON.parse(
      fs.readFileSync(path.join(repoPath, ".sourceflow", "config.json"), "utf8")
    );
    const base = String(cfg.baseUrl || cfg.cmsUrl || "");
    const m = base.match(/https?:\/\/([^.]+)\.sites\.sourceflow/i);
    if (m) return m[1];
  } catch {
    /* ignore */
  }
  return path.basename(repoPath);
}

// Does a parsed step look like a long-running dev/preview server (vs a
// one-shot setup command like `sourceflow init`)? Used to auto-append the
// dev command when the user only entered setup steps.
function looksLikeServer(step: ParsedStep): boolean {
  const joined = `${step.cmd} ${step.args.join(" ")}`.toLowerCase();
  return /(^|\s)(next\s+(dev|start)|vite|nuxt\s+dev|remix\s+dev)/.test(joined) ||
    /(npm|yarn|pnpm)\s+(run\s+)?(dev|start)\b/.test(joined);
}

// Match the first http(s)://...:port URL a dev server prints
// (Next.js: "- Local: http://localhost:3000", Vite: "Local: http://localhost:5173/").
const URL_RE = /(https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::(\d+))?[^\s]*)/i;

export interface StartResult {
  success: boolean;
  url?: string;
  port?: number;
  command?: string;
  error?: string;
  logs?: string[];
}

export interface StartOptions {
  // Optional custom command, e.g. "npx sourceflow init srx && npm run dev".
  // Parts split on "&&" run in sequence; the last one is the long-running
  // dev server we watch for a URL. Every part is validated against the
  // command-runner allowlist before anything runs.
  command?: string;
  // Force `next dev --webpack` instead of the default Turbopack (used when the
  // UI is Firefox, where the Turbopack dev worker errors and reload-loops).
  preferWebpack?: boolean;
}

interface ParsedStep {
  cmd: string;
  args: string[];
}

function parseCommand(command: string): { steps: ParsedStep[]; blocked: string | null } {
  const parts = command
    .split("&&")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const p of parts) {
    if (!isSafeCommand(p)) return { steps: [], blocked: p };
  }
  const steps = parts.map((p) => {
    const tokens = p.split(/\s+/);
    return { cmd: tokens[0], args: tokens.slice(1) };
  });
  return { steps, blocked: null };
}

export async function startPreview(
  repoPath: string,
  log: LogFn,
  options: StartOptions = {},
  readyTimeoutMs = 60000
): Promise<StartResult> {
  if (!fs.existsSync(repoPath)) {
    return { success: false, error: `Path does not exist: ${repoPath}` };
  }

  // Stop any existing preview first.
  if (child) {
    log("Stopping existing preview server...");
    await stopPreview();
  }

  // The dev command, expanded to webpack mode when requested (Firefox).
  const devSteps = resolveDevSteps(repoPath, !!options.preferWebpack);
  const singleDevStep: ParsedStep | null = devSteps ? devSteps[devSteps.length - 1] : null;
  const forcedWebpack =
    !!options.preferWebpack &&
    devSteps?.some((s) => s.cmd === "npx" && s.args.join(" ").includes("next dev --webpack"));
  if (forcedWebpack) {
    log("Forcing `next dev --webpack` (Turbopack dev worker hangs/reload-loops on these sites).");
  }

  let steps: ParsedStep[];

  if (options.command && options.command.trim()) {
    // Custom command from the user.
    const { steps: parsed, blocked } = parseCommand(options.command.trim());
    if (blocked) {
      return { success: false, error: `Command not allowed by safety policy: "${blocked}"` };
    }
    if (parsed.length === 0) {
      return { success: false, error: "Empty command" };
    }
    steps = parsed;
    // If the user only entered setup steps (e.g. `npx sourceflow init srx`)
    // and never a dev server, append the detected dev command automatically.
    if (!looksLikeServer(steps[steps.length - 1]) && singleDevStep) {
      steps.push(singleDevStep);
      log("Auto-appended dev server after setup command.");
    }
  } else if (
    isSourceflowProject(repoPath) &&
    devSteps &&
    !fs.existsSync(path.join(repoPath, ".sourceflow", "dynamic_pages.json"))
  ) {
    // Fallback: a SourceFlow project whose content wasn't pulled at clone/
    // checkout time. Pull it now via init, then run dev.
    const name = sourceflowProjectName(repoPath);
    steps = [{ cmd: "npx", args: ["sourceflow", "init", name] }, ...devSteps];
    log(`SourceFlow content missing — running sourceflow init "${name}", then the dev server.`);
  } else if (devSteps) {
    steps = devSteps;
  } else {
    return {
      success: false,
      error: "No 'dev' or 'start' script found in package.json. Enter a custom command.",
    };
  }

  const commandStr = steps.map((s) => `${s.cmd} ${s.args.join(" ")}`.trim()).join(" && ");
  log(`Starting preview: ${commandStr} (in ${repoPath})`);

  state = {
    running: true,
    repoPath,
    url: null,
    port: null,
    command: commandStr,
    startedAt: Date.now(),
    recentLogs: [],
  };

  // Run all but the last step to completion (setup, e.g. sourceflow init).
  const setupSteps = steps.slice(0, -1);
  const finalStep = steps[steps.length - 1];

  for (const s of setupSteps) {
    const label = `${s.cmd} ${s.args.join(" ")}`.trim();
    log(`Running setup step: ${label}`);
    const r = await run(s.cmd, s.args, {
      cwd: repoPath,
      timeout: 300000,
      onLog: (line, isErr) => {
        pushLog(line);
        log(line, isErr);
      },
    });
    if (!r.success) {
      state.running = false;
      return {
        success: false,
        command: commandStr,
        error: `Setup step failed: ${label}`,
        logs: state.recentLogs.slice(-50),
      };
    }
  }

  // `detached` puts the dev server in its own process group so stopPreview can
  // kill the whole tree (npm → next → next-server). Without this, SIGTERM hits
  // only the wrapper and the next-server child is orphaned — it keeps holding
  // its port, so each relaunch creeps to the next port (3002 → 3003 → …) and
  // the URL we report points at a stale, hung server.
  child = spawn(finalStep.cmd, finalStep.args, {
    cwd: repoPath,
    shell: false,
    detached: true,
    env: { ...process.env, FORCE_COLOR: "0", BROWSER: "none" },
  });

  return new Promise<StartResult>((resolve) => {
    let settled = false;

    const finish = (result: StartResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const timer = setTimeout(() => {
      // Server may still be booting; report what we have. The UI can poll status.
      finish({
        success: state.url !== null,
        url: state.url ?? undefined,
        port: state.port ?? undefined,
        command: commandStr,
        error: state.url ? undefined : "Timed out waiting for preview URL (server may still be starting)",
        logs: state.url ? undefined : state.recentLogs.slice(-50),
      });
    }, readyTimeoutMs);

    // Next 16's dev server emits a burst of "Unexpected response from worker:
    // undefined" uncaughtExceptions (plus their "at ignore-listed frames" stack
    // lines) during startup on large apps — thousands in ~1s — then recovers and
    // serves normally. Forwarding every line floods the terminal and makes a
    // healthy server look broken. We collapse the burst into one example line +
    // a suppressed-count summary. Nothing is hidden: the count is reported.
    let burstCount = 0;
    const isStartupNoise = (line: string) =>
      /Unexpected response from worker/i.test(line) ||
      /at ignore-listed frames/i.test(line) ||
      /^\s*⨯?\s*"?uncaughtException/i.test(line);
    const flushBurst = () => {
      if (burstCount > 0) {
        const msg = `… suppressed ${burstCount} more Next dev "Unexpected response from worker" startup line(s) (benign — server recovers)`;
        pushLog(msg);
        log(msg, false);
        burstCount = 0;
      }
    };

    const scan = (text: string, isError: boolean) => {
      text.split("\n").filter(Boolean).forEach((line) => {
        if (isStartupNoise(line)) {
          // Log the first occurrence, then count the rest.
          if (burstCount === 0) {
            pushLog(line);
            log(line, isError);
          }
          burstCount++;
          return;
        }
        flushBurst();
        pushLog(line);
        log(line, isError);
        if (!state.url) {
          const m = line.match(URL_RE);
          if (m) {
            state.url = m[1].replace(/\/$/, "");
            state.port = m[2] ? parseInt(m[2]) : state.url.startsWith("https") ? 443 : 80;
            finish({ success: true, url: state.url, port: state.port ?? undefined, command: commandStr });
          }
        }
      });
    };
    // Flush any trailing burst that wasn't followed by a normal line.
    const flushTimer = setInterval(flushBurst, 2000);
    flushTimer.unref?.();

    child!.stdout?.on("data", (c: Buffer) => scan(c.toString(), false));
    child!.stderr?.on("data", (c: Buffer) => scan(c.toString(), true));

    child!.on("error", (err) => {
      state.running = false;
      log(`Preview process error: ${err.message}`, true);
      finish({ success: false, error: err.message, command: commandStr, logs: state.recentLogs.slice(-50) });
    });

    child!.on("close", (code) => {
      clearInterval(flushTimer);
      flushBurst();
      state.running = false;
      state.url = null;
      const msg = `Preview server exited (code ${code ?? "?"})`;
      pushLog(msg);
      log(msg, code !== 0);
      child = null;
      finish({ success: false, error: msg, command: commandStr, logs: state.recentLogs.slice(-50) });
    });
  });
}

export async function stopPreview(): Promise<{ success: boolean }> {
  if (!child) {
    state.running = false;
    state.url = null;
    return { success: true };
  }

  const proc = child;
  child = null;

  // Kill the whole process group (negative pid) so next-server children die
  // too, freeing the port. Falls back to the single process if the group send
  // fails (e.g. it already exited).
  const killTree = (signal: NodeJS.Signals) => {
    try {
      if (proc.pid) process.kill(-proc.pid, signal);
      else proc.kill(signal);
    } catch {
      try {
        proc.kill(signal);
      } catch {
        /* already gone */
      }
    }
  };

  return new Promise((resolve) => {
    let resolved = false;
    const done = () => {
      if (resolved) return;
      resolved = true;
      state.running = false;
      state.url = null;
      state.port = null;
      resolve({ success: true });
    };

    proc.once("close", done);
    killTree("SIGTERM");
    // Force-kill the group if it doesn't exit promptly.
    setTimeout(() => {
      killTree("SIGKILL");
      done();
    }, 5000);
  });
}

export function getPreviewState(): PreviewState {
  return { ...state, recentLogs: state.recentLogs.slice(-50) };
}
