"use client";

import { useEffect, useRef, useState } from "react";

interface LogLine {
  id: number;
  text: string;
  type: "info" | "success" | "error" | "command";
  timestamp: Date;
}

interface LogStreamProps {
  wsUrl?: string;
  isActive: boolean;
  onComplete?: (success: boolean) => void;
}

let logIdCounter = 0;

export default function LogStream({ wsUrl, isActive, onComplete }: LogStreamProps) {
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!isActive || !wsUrl) return;

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      setIsConnected(true);
      addLog("Connected to local agent", "info");
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        const type =
          data.type === "error" ? "error" :
          data.type === "success" ? "success" :
          data.text?.startsWith("$") ? "command" : "info";
        addLog(data.text || data.message || String(data), type);

        if (data.type === "complete" || data.type === "done") {
          onComplete?.(data.success !== false);
        }
      } catch {
        addLog(event.data, "info");
      }
    };

    ws.onerror = () => {
      addLog("WebSocket error — is the local agent running?", "error");
      setIsConnected(false);
    };

    ws.onclose = () => {
      setIsConnected(false);
      addLog("Connection closed", "info");
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [isActive, wsUrl]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  function addLog(text: string, type: LogLine["type"] = "info") {
    setLogs((prev) => [
      ...prev,
      { id: logIdCounter++, text, type, timestamp: new Date() },
    ]);
  }

  if (!isActive && logs.length === 0) return null;

  const colorMap: Record<LogLine["type"], string> = {
    info: "text-muted",
    success: "text-accent",
    error: "text-danger",
    command: "text-info",
  };

  return (
    <div className="bg-bg rounded-xl border border-line-soft overflow-hidden shadow-sm">
      <div className="flex items-center justify-between px-4 py-2 border-b border-line-soft bg-surface-2">
        <div className="flex items-center gap-2">
          <div className={`w-2 h-2 rounded-full ${isConnected ? "bg-accent animate-pulse" : "bg-subtle"}`} />
          <span className="text-xs text-muted font-medium font-mono">Terminal Output</span>
        </div>
        <button
          onClick={() => setLogs([])}
          className="text-xs text-subtle hover:text-fg transition-colors duration-200 cursor-pointer"
        >
          Clear
        </button>
      </div>
      <div className="h-48 overflow-y-auto p-3 font-mono text-xs space-y-0.5">
        {logs.map((log) => (
          <div key={log.id} className={`flex gap-2 ${colorMap[log.type]}`}>
            <span className="text-subtle shrink-0">
              {log.timestamp.toLocaleTimeString("en-GB", { hour12: false })}
            </span>
            <span className={log.type === "command" ? "font-semibold text-fg" : ""}>
              {log.type === "command" && <span className="text-subtle">$ </span>}
              {log.text}
            </span>
          </div>
        ))}
        {isActive && isConnected && logs.length === 0 && (
          <div className="text-subtle animate-pulse">Waiting for output...</div>
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
