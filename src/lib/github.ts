import type {
  GitHubPR,
  GitHubFile,
  GitHubCommit,
  GitHubReview,
  PRData,
  ParsedPRUrl,
  OpenPRListItem,
  GitHubUser,
  GitHubLabel,
} from "./types";

const GITHUB_API = "https://api.github.com";

function getHeaders(): HeadersInit {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN environment variable is not set");
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

export function parsePRUrl(url: string): ParsedPRUrl {
  const patterns = [
    /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/,
    /^([^/]+)\/([^/]+)#(\d+)$/,
    /^([^/]+)\/([^/]+)\/pull\/(\d+)$/,
  ];

  for (const pattern of patterns) {
    const match = url.trim().match(pattern);
    if (match) {
      return {
        owner: match[1],
        repo: match[2],
        pullNumber: parseInt(match[3], 10),
      };
    }
  }

  throw new Error(
    `Invalid PR URL format. Expected: https://github.com/owner/repo/pull/123\nGot: ${url}`
  );
}

async function githubFetch<T>(path: string): Promise<T> {
  const response = await fetch(`${GITHUB_API}${path}`, {
    headers: getHeaders(),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    if (response.status === 404) {
      throw new Error(`Not found: ${path}. Check the PR URL and your GITHUB_TOKEN permissions.`);
    }
    if (response.status === 401) {
      throw new Error("GitHub authentication failed. Check your GITHUB_TOKEN.");
    }
    if (response.status === 403) {
      const rateLimitReset = response.headers.get("X-RateLimit-Reset");
      if (rateLimitReset) {
        const resetTime = new Date(parseInt(rateLimitReset) * 1000);
        throw new Error(`GitHub rate limit exceeded. Resets at ${resetTime.toLocaleTimeString()}.`);
      }
      throw new Error("GitHub access forbidden. Check token scopes.");
    }
    throw new Error(`GitHub API error ${response.status}: ${body}`);
  }

  return response.json() as Promise<T>;
}

async function githubFetchAll<T>(path: string): Promise<T[]> {
  const results: T[] = [];
  let page = 1;
  const perPage = 100;

  while (true) {
    const separator = path.includes("?") ? "&" : "?";
    const items = await githubFetch<T[]>(`${path}${separator}per_page=${perPage}&page=${page}`);
    results.push(...items);
    if (items.length < perPage) break;
    page++;
  }

  return results;
}

export async function fetchPR(owner: string, repo: string, pullNumber: number): Promise<GitHubPR> {
  const data = await githubFetch<Record<string, unknown>>(
    `/repos/${owner}/${repo}/pulls/${pullNumber}`
  );

  return {
    ...(data as Omit<GitHubPR, "owner" | "repo">),
    owner,
    repo,
  } as GitHubPR;
}

export async function fetchPRFiles(
  owner: string,
  repo: string,
  pullNumber: number
): Promise<GitHubFile[]> {
  return githubFetchAll<GitHubFile>(`/repos/${owner}/${repo}/pulls/${pullNumber}/files`);
}

export async function fetchPRCommits(
  owner: string,
  repo: string,
  pullNumber: number
): Promise<GitHubCommit[]> {
  return githubFetchAll<GitHubCommit>(`/repos/${owner}/${repo}/pulls/${pullNumber}/commits`);
}

export async function fetchPRReviews(
  owner: string,
  repo: string,
  pullNumber: number
): Promise<GitHubReview[]> {
  return githubFetchAll<GitHubReview>(`/repos/${owner}/${repo}/pulls/${pullNumber}/reviews`);
}

export async function fetchPRData(owner: string, repo: string, pullNumber: number): Promise<PRData> {
  const [pr, files, commits, reviews] = await Promise.all([
    fetchPR(owner, repo, pullNumber),
    fetchPRFiles(owner, repo, pullNumber),
    fetchPRCommits(owner, repo, pullNumber),
    fetchPRReviews(owner, repo, pullNumber),
  ]);

  return { pr, files, commits, reviews };
}

interface SearchIssueItem {
  number: number;
  title: string;
  html_url: string;
  repository_url: string;
  draft?: boolean;
  comments: number;
  created_at: string;
  updated_at: string;
  user: GitHubUser;
  labels: GitHubLabel[];
}

/**
 * List the organisations the token's user belongs to. Used to scope the open-PR
 * search — the GitHub search API needs an `org:`/`repo:` qualifier, otherwise it
 * searches all of GitHub. Falls back to `[]` if the call fails.
 */
async function fetchUserOrgs(): Promise<string[]> {
  try {
    const orgs = await githubFetch<Array<{ login: string }>>("/user/orgs?per_page=100");
    return orgs.map((o) => o.login);
  } catch {
    return [];
  }
}

/**
 * Fetch open PRs the token can see, most-recently-updated first.
 * Scoped to the user's orgs (plus any PRs they're involved in) so the search
 * has a qualifier. `limit` caps the result count (GitHub search max 100/page).
 */
export async function fetchOpenPRs(limit = 50): Promise<OpenPRListItem[]> {
  const orgs = await fetchUserOrgs();
  const scope = orgs.length
    ? orgs.map((o) => `org:${o}`).join(" ")
    : "involves:@me";

  const q = encodeURIComponent(`is:pr is:open ${scope}`);
  const perPage = Math.min(limit, 100);
  const data = await githubFetch<{ items: SearchIssueItem[] }>(
    `/search/issues?q=${q}&sort=updated&order=desc&per_page=${perPage}`
  );

  return (data.items ?? []).map((item) => ({
    number: item.number,
    title: item.title,
    html_url: item.html_url,
    // repository_url looks like ".../repos/owner/repo" → take the "owner/repo" tail.
    repo: item.repository_url.split("/repos/")[1] ?? "",
    draft: item.draft ?? false,
    comments: item.comments,
    created_at: item.created_at,
    updated_at: item.updated_at,
    user: item.user,
    labels: item.labels ?? [],
  }));
}

export async function submitReview(
  owner: string,
  repo: string,
  pullNumber: number,
  event: "APPROVE" | "REQUEST_CHANGES" | "COMMENT",
  body: string
): Promise<void> {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN environment variable is not set");

  if (event === "APPROVE" && !body.trim()) {
    body = "LGTM! Approved after AI-assisted review.";
  }

  const response = await fetch(
    `${GITHUB_API}/repos/${owner}/${repo}/pulls/${pullNumber}/reviews`,
    {
      method: "POST",
      headers: {
        ...getHeaders(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ event, body }),
    }
  );

  if (!response.ok) {
    const errorBody = await response.text().catch(() => "");
    throw new Error(`Failed to submit review: ${response.status} ${errorBody}`);
  }
}
