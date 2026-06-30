import { spawn, SpawnOptionsWithoutStdio } from "child_process";

export interface RunOptions {
  cwd?: string;
  timeout?: number;
  onLog?: (line: string, isError: boolean) => void;
}

export interface RunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  success: boolean;
}

// Blocked commands — never execute
const BLOCKED_PATTERNS = [
  /rm\s+-rf?\s+\//, // rm -rf /
  />\s*\/dev\/sd/, // overwrite block device
  /dd\s+if=.*of=\/dev/, // dd to disk
  /mkfs/, // format filesystem
  /shutdown/, // shutdown
  /reboot/, // reboot
  /curl.*\|\s*(?:bash|sh|zsh)/, // curl | bash
  /wget.*\|\s*(?:bash|sh|zsh)/, // wget | bash
];

function isBlocked(command: string): boolean {
  return BLOCKED_PATTERNS.some((p) => p.test(command));
}

// Allowlisted safe command prefixes for repo operations
const ALLOWED_PREFIXES = [
  "git ",
  "npm ",
  "npx ",
  "node ",
  "yarn ",
  "pnpm ",
  "ls ",
  "ls\n",
  "pwd",
  "echo ",
  "cat ",
];

export function isSafeCommand(command: string): boolean {
  if (isBlocked(command)) return false;
  const trimmed = command.trim().toLowerCase();
  return ALLOWED_PREFIXES.some((p) => trimmed.startsWith(p));
}

export function run(
  command: string,
  args: string[],
  options: RunOptions = {}
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const { cwd, timeout = 120000, onLog } = options;

    const child = spawn(command, args, {
      cwd,
      shell: false,
      env: { ...process.env, FORCE_COLOR: "0" },
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
    }, timeout);

    child.stdout.on("data", (chunk: Buffer) => {
      const text = chunk.toString();
      stdout += text;
      if (onLog) {
        text.split("\n").filter(Boolean).forEach((l) => onLog(l, false));
      }
    });

    child.stderr.on("data", (chunk: Buffer) => {
      const text = chunk.toString();
      stderr += text;
      if (onLog) {
        text.split("\n").filter(Boolean).forEach((l) => onLog(l, true));
      }
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) {
        resolve({ exitCode: -1, stdout, stderr: "Command timed out", success: false });
      } else {
        resolve({ exitCode: code ?? 0, stdout, stderr, success: (code ?? 1) === 0 });
      }
    });
  });
}

export async function runShell(
  shellCommand: string,
  options: RunOptions = {}
): Promise<RunResult> {
  return run("/bin/sh", ["-c", shellCommand], options);
}
