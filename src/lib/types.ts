// GitHub PR types

export interface GitHubUser {
  login: string;
  avatar_url: string;
  html_url: string;
}

export interface GitHubLabel {
  id: number;
  name: string;
  color: string;
  description?: string;
}

export interface GitHubBranch {
  label: string;
  ref: string;
  sha: string;
  repo: {
    full_name: string;
    clone_url: string;
    ssh_url: string;
    html_url: string;
  };
}

export interface GitHubPR {
  number: number;
  title: string;
  body: string | null;
  state: "open" | "closed" | "merged";
  html_url: string;
  created_at: string;
  updated_at: string;
  merged_at: string | null;
  draft: boolean;
  user: GitHubUser;
  assignees: GitHubUser[];
  reviewers: GitHubUser[];
  labels: GitHubLabel[];
  base: GitHubBranch;
  head: GitHubBranch;
  additions: number;
  deletions: number;
  changed_files: number;
  commits: number;
  mergeable: boolean | null;
  mergeable_state: string;
  owner: string;
  repo: string;
}

export interface GitHubFile {
  filename: string;
  status: "added" | "removed" | "modified" | "renamed" | "copied" | "changed" | "unchanged";
  additions: number;
  deletions: number;
  changes: number;
  patch?: string;
  previous_filename?: string;
  blob_url: string;
  raw_url: string;
}

export interface GitHubCommit {
  sha: string;
  commit: {
    message: string;
    author: {
      name: string;
      email: string;
      date: string;
    };
  };
  author: GitHubUser | null;
  html_url: string;
}

export interface GitHubReview {
  id: number;
  user: GitHubUser;
  body: string | null;
  state: "APPROVED" | "CHANGES_REQUESTED" | "COMMENTED" | "DISMISSED" | "PENDING";
  submitted_at: string;
  html_url: string;
}

export interface PRData {
  pr: GitHubPR;
  files: GitHubFile[];
  commits: GitHubCommit[];
  reviews: GitHubReview[];
}

// Open PR listing (from the search API) — the lightweight shape used on the
// homepage list, not the full PRData fetched when a PR is opened.
export interface OpenPRListItem {
  number: number;
  title: string;
  html_url: string;
  repo: string; // "owner/repo"
  draft: boolean;
  comments: number;
  created_at: string;
  updated_at: string;
  user: GitHubUser;
  labels: GitHubLabel[];
}

// AI Analysis types

export type RiskLevel = "low" | "medium" | "high" | "critical";
export type IssueSeverity = "critical" | "major" | "minor" | "info";

export interface AIIssue {
  severity: IssueSeverity;
  title: string;
  description: string;
  file?: string;
  line?: number;
  suggestion?: string;
}

export interface AISuggestion {
  title: string;
  description: string;
  priority: "high" | "medium" | "low";
}

export interface AIAnalysis {
  summary: string;
  riskLevel: RiskLevel;
  riskReason: string;
  issues: AIIssue[];
  suggestions: AISuggestion[];
  codeQuality: {
    score: number;
    observations: string[];
  };
  securityConcerns: string[];
  testingNotes: string;
  reviewRecommendation: "approve" | "request_changes" | "comment";
  reviewComment: string;
}

// Local Agent types

export interface LocalRepo {
  path: string;
  repoName: string;
  remoteUrl: string;
  currentBranch: string;
}

export interface AgentStatus {
  connected: boolean;
  version: string;
  scanDirs: string[];
}

export interface SetupResult {
  success: boolean;
  path: string;
  action: "cloned" | "pulled" | "already_exists";
  logs: string[];
}

export interface CheckoutResult {
  success: boolean;
  branch: string;
  logs: string[];
}

export interface ValidationResults {
  install: { success: boolean; output: string };
  lint: { success: boolean; output: string; skipped?: boolean };
  build: { success: boolean; output: string; skipped?: boolean };
  test: { success: boolean; output: string; skipped?: boolean };
}

// UI state types

export type AppState = "idle" | "loading" | "loaded" | "analyzing" | "error";

export type ReviewAction = "APPROVE" | "REQUEST_CHANGES" | "COMMENT";

export interface ReviewSubmission {
  action: ReviewAction;
  comment: string;
}

export interface ParsedPRUrl {
  owner: string;
  repo: string;
  pullNumber: number;
}
