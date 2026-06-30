import fs from "fs";
import path from "path";

// Maps the files a PR changed to the places you can SEE the change in a
// running SourceFlow site:
//   1. Builder components (src/builder/<Name>) → the dynamic pages that
//      render them (from .sourceflow/dynamic_pages.json), plus an isolated
//      preview on the /components page via postMessage.
//   2. Page files (src/pages/**/*.page.{js,jsx}) → their static route.

export interface DynamicPageBlock {
  id?: string;
  component?: string;
  props?: Record<string, unknown>;
  content?: DynamicPageBlock[];
  [key: string]: unknown;
}

export interface DynamicPage {
  id: string;
  title: string;
  url_slug: string;
  is_draft?: boolean;
  content: DynamicPageBlock[];
}

export interface ResolvedComponent {
  name: string;
  files: string[];
  // Pages (dynamic) that render this component.
  pageSlugs: { slug: string; title: string }[];
  // Real content block(s) using this component, ready to postMessage to /components.
  sampleBlocks: DynamicPageBlock[] | null;
}

export interface ResolvedRoute {
  route: string;
  source: "page-file" | "dynamic-page";
  title?: string;
  file?: string;
}

export interface ResolveResult {
  isSourceflow: boolean;
  hasComponentPreviewPage: boolean;
  componentPreviewRoute: string; // "/components"
  components: ResolvedComponent[];
  routes: ResolvedRoute[];
  affectsAllDynamicPages: boolean; // true if the [...url_slugs] renderer or builder index changed
  notes: string[];
}

// Default Next.js page extensions. SourceFlow generations differ:
//   - aurelius / src-based older sites set pageExtensions:["page.jsx","page.js"]
//     so only *.page.{js,jsx} files are pages.
//   - flat older sites (e.g. tradewind) set nothing, so EVERY pages/**/*.{jsx,js,
//     tsx,ts} is a route. We read next.config to tell which applies.
const DEFAULT_PAGE_EXT_RE = /\.(jsx?|tsx?)$/;
const STYLE_EXT_RE = /\.(s?css|sass|less)$/;
// Directories that hold named components across SourceFlow generations.
const COMPONENT_ROOTS = ["builder", "components", "custom", "core", "modules"];
const PASCAL_RE = /^[A-Z][A-Za-z0-9]*$/;

// A barrel `index` (re-exports every component) or `definitions` file directly
// under a component root is the "renders everything" registry layer. `src/` is
// optional so flat older sites (no src/) match too. REGISTRY_INDEX_RE = just the
// barrel (used to stop the import walk); REGISTRY_DEFS_RE also covers definitions
// (used to flag a changed file as affecting every builder-rendered page).
// Case-insensitive: some repos name the dir `Builder` (capital), and a git diff
// may report it either way on a case-insensitive filesystem.
const REGISTRY_INDEX_RE = new RegExp(
  `(?:^|/)(?:src/)?(?:${COMPONENT_ROOTS.join("|")})/index\\.(jsx?|tsx?)$`,
  "i"
);
const REGISTRY_DEFS_RE = new RegExp(
  `(?:^|/)(?:src/)?(?:${COMPONENT_ROOTS.join("|")})/(index\\.(jsx?|tsx?)|definitions[^/]*)$`,
  "i"
);

// Pull the component name from a file path, structure-agnostically.
// src/builder/HeroBanner/index.jsx        → HeroBanner
// src/custom/ui/FormUI/styles.scss        → FormUI
// src/components/JobsCarousel/foo.tsx     → JobsCarousel
// Strategy: the deepest PascalCase directory segment (that's the component
// folder). Falls back to a PascalCase filename.
function componentNameFromPath(file: string): string | null {
  const parts = file.split("/");
  const fileName = parts[parts.length - 1];
  const dirSegments = parts.slice(0, -1);

  // Deepest PascalCase directory segment.
  for (let i = dirSegments.length - 1; i >= 0; i--) {
    if (PASCAL_RE.test(dirSegments[i])) return dirSegments[i];
  }
  // Otherwise a PascalCase, non-index filename (e.g. HeroBanner.jsx).
  const base = fileName.replace(SOURCE_EXT_RE, "").replace(STYLE_EXT_RE, "");
  if (base !== "index" && PASCAL_RE.test(base)) return base;
  return null;
}

// True if the file lives under a recognized component root.
function underComponentRoot(file: string): boolean {
  return COMPONENT_ROOTS.some((r) => new RegExp(`(?:^|/)(?:src/)?${r}/`, "i").test(file));
}

// The name of a top-level CMS/builder component: the PascalCase segment that
// is the DIRECT child of a component root (e.g. src/custom/Form → "Form",
// src/builder/HeroBanner → "HeroBanner"). Returns null for primitives nested
// deeper (e.g. src/custom/ui/FormUI → null, since "ui" isn't PascalCase) — those
// are intermediates the import-walk should climb past.
function cmsSurfaceName(file: string): string | null {
  for (const r of COMPONENT_ROOTS) {
    const m = file.match(new RegExp(`(?:^|/)(?:src/)?${r}/([^/]+)`, "i"));
    if (m && PASCAL_RE.test(m[1])) return m[1];
  }
  return null;
}

// Which file extensions count as Pages-Router pages for THIS repo. Reads
// `pageExtensions` from next.config.{js,mjs,ts}; falls back to the Next.js
// default (.js/.jsx/.ts/.tsx — i.e. every file in pages/ is a route).
function pagesRouterExtRe(repoPath: string): RegExp {
  const configFile = ["next.config.js", "next.config.mjs", "next.config.ts"]
    .map((f) => path.join(repoPath, f))
    .find((f) => fs.existsSync(f));
  if (configFile) {
    try {
      const txt = fs.readFileSync(configFile, "utf8");
      const m = txt.match(/pageExtensions\s*:\s*\[([^\]]*)\]/);
      if (m) {
        const exts = [...m[1].matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1]);
        if (exts.length) {
          const alt = exts.map((e) => e.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
          return new RegExp(`\\.(${alt})$`);
        }
      }
    } catch {
      /* fall through to default */
    }
  }
  return DEFAULT_PAGE_EXT_RE;
}

// Derive a route from a Next.js page file — supports both routers:
//   Pages Router: src/pages/about/index.page.js          → /about
//                 pages/about/index.jsx (flat sites)      → /about
//   App Router:   src/app/(root)/ai-job-search/page.js   → /ai-job-search
// Route groups (parens) and parallel slots (@x) are stripped; dynamic
// segments ([x], [[...x]]) are returned as-is so callers can flag them.
// `pagesExtRe` is the repo's Pages-Router page extension matcher (see above).
function routeFromPageFile(file: string, pagesExtRe: RegExp): string | null {
  // App Router: .../app/**/page.{js,jsx,tsx}
  const appIdx = file.search(/(?:^|\/)app\//);
  if (appIdx !== -1 && /\/page\.(jsx?|tsx?)$/.test(file)) {
    let rel = file.slice(file.indexOf("app/") + "app/".length).replace(/\/page\.(jsx?|tsx?)$/, "");
    const segs = rel
      .split("/")
      .filter((s) => s && !/^\(.*\)$/.test(s) && !s.startsWith("@")); // drop groups & slots
    const route = "/" + segs.join("/");
    return route === "/" ? "/" : route.replace(/\/$/, "");
  }

  // Pages Router: .../pages/**/*.{page.}?{js,jsx,ts,tsx} (or plain index)
  const idx = file.indexOf("pages/");
  if (idx !== -1 && pagesExtRe.test(file)) {
    let rel = file.slice(idx + "pages/".length).replace(pagesExtRe, "");
    if (rel === "api" || rel.startsWith("api/")) return null; // API routes aren't pages
    const base = rel.split("/").pop() || "";
    if (base.startsWith("_")) return null; // _app, _document, _error
    rel = rel.replace(/\/index$/, "").replace(/^index$/, "");
    const route = "/" + rel;
    return route === "/" ? "/" : route.replace(/\/$/, "");
  }

  return null;
}

// Recursively collect the set of component names used inside a content tree.
function collectComponentNames(blocks: DynamicPageBlock[], into: Set<string>) {
  for (const b of blocks) {
    if (b?.component) into.add(b.component);
    if (Array.isArray(b?.content)) collectComponentNames(b.content, into);
    // Some props embed nested blocks (e.g. arrays of blocks).
    for (const v of Object.values(b?.props || {})) {
      if (Array.isArray(v)) {
        const nested = v.filter((x) => x && typeof x === "object" && "component" in x) as DynamicPageBlock[];
        if (nested.length) collectComponentNames(nested, into);
      }
    }
  }
}

function loadDynamicPages(repoPath: string): DynamicPage[] | null {
  const p = path.join(repoPath, ".sourceflow", "dynamic_pages.json");
  if (!fs.existsSync(p)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(p, "utf8"));
    return Array.isArray(parsed) ? (parsed as DynamicPage[]) : null;
  } catch {
    return null;
  }
}

function hasComponentsPreviewPage(repoPath: string): boolean {
  const candidates = [
    "src/pages/components.page.js",
    "src/pages/components.page.jsx",
    "pages/components.page.js",
    "pages/components.page.jsx",
    // Flat older sites (e.g. tradewind) use plain extensions.
    "src/pages/components.js",
    "src/pages/components.jsx",
    "pages/components.js",
    "pages/components.jsx",
  ];
  return candidates.some((rel) => fs.existsSync(path.join(repoPath, rel)));
}

// ─── Reverse import-graph traversal ──────────────────────────────────────────
// For a deep file (e.g. src/ui/FormUi) that isn't referenced directly in the
// CMS, find what imports it and walk upward until we hit a builder/CMS
// component (→ map to pages) or a page file (→ route).

const SOURCE_EXT_RE = /\.(jsx?|tsx?|mjs)$/;
// Captures the module specifier from `from "X"`, `import "X"`, `import("X")`,
// `require("X")`, and `export ... from "X"`.
const SPEC_RE = /(?:from|import|require)\s*\(?\s*['"]([^'"]+)['"]/g;

function listSourceFiles(repoPath: string): string[] {
  const root = fs.existsSync(path.join(repoPath, "src")) ? path.join(repoPath, "src") : repoPath;
  const out: string[] = [];
  const skip = new Set(["node_modules", ".next", ".git", ".sourceflow", "dist", "build", "out"]);

  const walk = (dir: string, depth: number) => {
    if (depth > 12 || out.length > 5000) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".") && e.name !== ".") continue;
      if (skip.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (SOURCE_EXT_RE.test(e.name)) out.push(full);
    }
  };
  walk(root, 0);
  return out;
}

// Map of repo-relative file → the module specifiers it imports.
function buildSpecifierIndex(repoPath: string): Map<string, string[]> {
  const index = new Map<string, string[]>();
  for (const abs of listSourceFiles(repoPath)) {
    let content: string;
    try {
      const stat = fs.statSync(abs);
      if (stat.size > 300_000) continue;
      content = fs.readFileSync(abs, "utf8");
    } catch {
      continue;
    }
    // Drop whole-line `//` comments so commented-out imports don't register as
    // real importers (string literals with `//`, e.g. URLs, are left intact).
    content = content
      .split("\n")
      .map((l) => (l.trimStart().startsWith("//") ? "" : l))
      .join("\n");
    const specs: string[] = [];
    let m: RegExpExecArray | null;
    SPEC_RE.lastIndex = 0;
    while ((m = SPEC_RE.exec(content)) !== null) {
      specs.push(m[1]);
    }
    const rel = path.relative(repoPath, abs).split(path.sep).join("/");
    index.set(rel, specs);
  }
  return index;
}

// Normalize a file path to its module key: drop extension, /index, and src/.
function moduleKeyFor(relFile: string): { modPath: string; name: string } {
  const p = relFile
    .replace(SOURCE_EXT_RE, "")
    .replace(STYLE_EXT_RE, "")
    .replace(/\/index$/, "")
    .replace(/^src\//, "");
  const name = p.split("/").pop() || p;
  return { modPath: p, name };
}

// Basenames too generic to match a component by filename alone.
const GENERIC_NAMES = new Set([
  "styles", "style", "index", "utils", "util", "helpers", "helper",
  "constants", "types", "type", "config", "data", "schema", "props",
]);

function specMatches(spec: string, modPath: string, name: string): boolean {
  const s = spec
    .replace(/^@\//, "")
    .replace(SOURCE_EXT_RE, "")
    .replace(STYLE_EXT_RE, "")
    .replace(/\/index$/, "");
  if (s === modPath) return true;
  if (s.endsWith("/" + modPath)) return true;
  // Filename-only match — but only for specific (non-generic) names.
  if (GENERIC_NAMES.has(name)) return false;
  const base = s.split("/").pop();
  return base === name;
}

function findImporters(targetRel: string, specIndex: Map<string, string[]>): string[] {
  const { modPath, name } = moduleKeyFor(targetRel);
  const importers: string[] = [];
  for (const [file, specs] of specIndex) {
    if (file === targetRel) continue;
    if (specs.some((s) => specMatches(s, modPath, name))) importers.push(file);
  }
  return importers;
}

// Walk up from `start`, collecting builder/CMS component names and page routes.
function walkUpToSurfaces(
  start: string,
  specIndex: Map<string, string[]>,
  dynamicComponentNames: Set<string>,
  pagesExtRe: RegExp,
  repoPath: string,
  targetName: string | null
): { components: Set<string>; routes: Map<string, string> } {
  const components = new Set<string>();
  const routes = new Map<string, string>(); // route → file
  const visited = new Set<string>([start]);
  let frontier = [start];
  let depth = 0;

  // Does a file's source mention the component we're tracing by name? Used to
  // pick which importers of a barrel re-export actually render this component.
  const srcCache = new Map<string, string>();
  const nameRe = targetName ? new RegExp(`\\b${targetName}\\b`) : null;
  const referencesTarget = (rel: string): boolean => {
    if (!nameRe) return false;
    let src = srcCache.get(rel);
    if (src === undefined) {
      try {
        src = fs.readFileSync(path.join(repoPath, rel), "utf8");
      } catch {
        src = "";
      }
      srcCache.set(rel, src);
    }
    return nameRe.test(src);
  };

  // Classify one importer: record a route/component surface (terminal) and
  // return null, or return the file to keep climbing from.
  const classify = (imp: string): string | null => {
    const route = routeFromPageFile(imp, pagesExtRe);
    if (route) {
      if (!/\[/.test(route)) routes.set(route, imp); // skip catch-all
      return null; // page is a terminal surface
    }
    // Top-level builder/custom component, or any file whose component name is
    // used in the CMS → terminal rendering surface.
    const surface = cmsSurfaceName(imp);
    if (surface) {
      components.add(surface);
      return null;
    }
    const name = componentNameFromPath(imp);
    if (name && dynamicComponentNames.has(name)) {
      components.add(name);
      return null;
    }
    return imp; // intermediate (ui/hooks/util primitive) — keep climbing
  };

  while (frontier.length && depth < 8) {
    const next: string[] = [];
    for (const cur of frontier) {
      for (const imp of findImporters(cur, specIndex)) {
        if (visited.has(imp)) continue;
        visited.add(imp);

        // A barrel registry re-exports every component. Climbing through it
        // blindly explodes to every unrelated importer, so forward only to the
        // barrel's importers that actually reference this component by name.
        if (REGISTRY_INDEX_RE.test(imp)) {
          for (const via of findImporters(imp, specIndex)) {
            if (visited.has(via) || !referencesTarget(via)) continue;
            visited.add(via);
            const climb = classify(via);
            if (climb) next.push(climb);
          }
          continue;
        }

        const climb = classify(imp);
        if (climb) next.push(climb);
      }
    }
    frontier = next;
    depth++;
  }
  return { components, routes };
}

export function resolveRoutes(repoPath: string, changedFiles: string[]): ResolveResult {
  const dynamicPages = loadDynamicPages(repoPath);
  const isSourceflow = dynamicPages !== null;
  const notes: string[] = [];
  const pagesExtRe = pagesRouterExtRe(repoPath);

  const result: ResolveResult = {
    isSourceflow,
    hasComponentPreviewPage: hasComponentsPreviewPage(repoPath),
    componentPreviewRoute: "/components",
    components: [],
    routes: [],
    affectsAllDynamicPages: false,
    notes,
  };

  // 1. Static page-file routes.
  const seenRoutes = new Set<string>();
  for (const file of changedFiles) {
    const route = routeFromPageFile(file, pagesExtRe);
    if (route) {
      // The dynamic catch-all renderer affects every dynamic page.
      if (/\[\.\.\.|\[/.test(route)) {
        result.affectsAllDynamicPages = true;
        notes.push(`Dynamic route renderer changed (${file}) — affects all dynamic pages.`);
        continue;
      }
      if (!seenRoutes.has(route)) {
        seenRoutes.add(route);
        result.routes.push({ route, source: "page-file", file });
      }
    }
  }

  // Component names actually used across the CMS (for surface detection).
  const dynamicComponentNames = new Set<string>();
  if (dynamicPages) {
    for (const page of dynamicPages) {
      if (!page.is_draft) collectComponentNames(page.content || [], dynamicComponentNames);
    }
  }

  const isCmsOrBuilder = (file: string): string | null => {
    const surface = cmsSurfaceName(file);
    if (surface) return surface;
    const name = componentNameFromPath(file);
    return name && dynamicComponentNames.has(name) ? name : null;
  };

  // 2. Builder/component changes (direct), plus deep files needing a graph walk.
  const componentFiles = new Map<string, string[]>();
  const addComponentFile = (name: string, file: string) => {
    const arr = componentFiles.get(name) || [];
    if (!arr.includes(file)) arr.push(file);
    componentFiles.set(name, arr);
  };

  const deepFiles: string[] = [];
  for (const file of changedFiles) {
    // A change to a builder/custom/core registry or definitions touches everything.
    if (REGISTRY_DEFS_RE.test(file)) {
      result.affectsAllDynamicPages = true;
      notes.push(`Component registry changed (${file}) — affects all builder-rendered pages.`);
      continue;
    }
    if (routeFromPageFile(file, pagesExtRe)) continue; // already handled in step 1

    const direct = isCmsOrBuilder(file);
    if (direct) {
      addComponentFile(direct, file);
      // A "direct" hit only means the file sits under a component root with a
      // PascalCase name — the component may not be a CMS block at all (e.g.
      // imported straight into a page file). So always trace importers: source
      // files for App-Router/page routes, style files from their component dir.
      if (SOURCE_EXT_RE.test(file) || STYLE_EXT_RE.test(file)) deepFiles.push(file);
    } else if (SOURCE_EXT_RE.test(file) || STYLE_EXT_RE.test(file)) {
      // ui/hooks/lib/style/feature-component not directly in the CMS — trace upward.
      deepFiles.push(file);
    }
  }

  // 3. Reverse import-graph walk for deep files.
  if (deepFiles.length > 0) {
    const specIndex = buildSpecifierIndex(repoPath);
    for (const file of deepFiles) {
      let rel = file.replace(/^\.?\//, "");
      // A style file (e.g. FormUI/styles.scss) is imported by its sibling
      // component entry — walk from the containing component module instead so
      // we match on the component name, not the generic "styles".
      if (STYLE_EXT_RE.test(rel)) {
        rel = rel.replace(/\/[^/]+$/, ""); // → src/custom/ui/FormUI
      }
      // The component name we're tracing — used to disambiguate barrel imports.
      const targetName = cmsSurfaceName(rel) || componentNameFromPath(rel);
      const { components: foundComps, routes: foundRoutes } = walkUpToSurfaces(
        rel,
        specIndex,
        dynamicComponentNames,
        pagesExtRe,
        repoPath,
        targetName
      );
      for (const name of foundComps) addComponentFile(name, file);
      for (const [route, srcFile] of foundRoutes) {
        if (!seenRoutes.has(route)) {
          seenRoutes.add(route);
          result.routes.push({ route, source: "page-file", file: srcFile });
        }
      }
      if (foundComps.size === 0 && foundRoutes.size === 0) {
        notes.push(`Couldn't trace ${file} to a component or page via imports.`);
      }
    }
  }

  for (const [name, files] of componentFiles) {
    const pageSlugs: { slug: string; title: string }[] = [];
    let sampleBlocks: DynamicPageBlock[] | null = null;

    if (dynamicPages) {
      for (const page of dynamicPages) {
        if (page.is_draft) continue;
        const used = new Set<string>();
        collectComponentNames(page.content || [], used);
        if (used.has(name)) {
          pageSlugs.push({ slug: page.url_slug, title: page.title });
          // Capture the first real usage's blocks for isolated preview.
          if (!sampleBlocks) {
            const blocks = (page.content || []).filter((b) => b.component === name);
            if (blocks.length) sampleBlocks = blocks;
          }
        }
      }
    }

    result.components.push({ name, files, pageSlugs, sampleBlocks });

    // Add the dynamic pages as routes too (deduped).
    for (const { slug, title } of pageSlugs) {
      const route = "/" + slug;
      if (!seenRoutes.has(route)) {
        seenRoutes.add(route);
        result.routes.push({ route, source: "dynamic-page", title });
      }
    }
  }

  if (result.routes.length === 0 && !result.affectsAllDynamicPages) {
    notes.push("No specific route resolved — falling back to the site homepage.");
  }

  return result;
}
