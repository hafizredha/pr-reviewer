"use client";

import { useState } from "react";
import PRInput from "@/components/PRInput";
import ReviewDashboard from "@/components/ReviewDashboard";
import type { PRData } from "@/lib/types";

export default function Home() {
  const [prData, setPrData] = useState<PRData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handlePRSubmit(url: string) {
    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch(`/api/github/pr?url=${encodeURIComponent(url)}`);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to fetch PR data");
      }

      setPrData(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "An unexpected error occurred");
    } finally {
      setIsLoading(false);
    }
  }

  function handleBack() {
    // Stop any running preview dev server before leaving. Unmounting LocalSync
    // doesn't kill it, and an orphaned `next dev` keeps holding its port and can
    // even recreate a repo folder you've deleted. Fire-and-forget; stop-preview
    // is a no-op when nothing is running.
    fetch("/api/agent/stop-preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    }).catch(() => {});
    setPrData(null);
    setError(null);
  }

  if (prData) {
    return <ReviewDashboard prData={prData} onBack={handleBack} />;
  }

  return <PRInput onSubmit={handlePRSubmit} isLoading={isLoading} error={error} />;
}
