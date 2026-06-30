import fs from "fs";
import path from "path";

// The agent is a separate Node process from Next.js, so it doesn't get
// .env.local automatically. Load it from the project root (the parent of
// this local-agent/ folder) so REPO_SCAN_DIRS etc. are available.
// Existing process.env values win — we never overwrite what's already set.
function loadEnvFile(filePath: string) {
  if (!fs.existsSync(filePath)) return;
  const raw = fs.readFileSync(filePath, "utf8");
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    // Strip surrounding quotes if present.
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

// Try the project root (../.env.local) and the cwd as fallbacks.
const candidates = [
  path.resolve(process.cwd(), "..", ".env.local"),
  path.resolve(process.cwd(), ".env.local"),
];

for (const candidate of candidates) {
  loadEnvFile(candidate);
}
