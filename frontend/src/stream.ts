import { useEffect, useRef, useState } from "react";
import { getAccessToken, refreshSession } from "./api";
import type { StreamEvent } from "./types";

export type StreamStatus = "connecting" | "live" | "offline";

/**
 * Live updates over /api/v1/stream. The token is sent as the first message (never in the URL, so it
 * doesn't end up in proxy logs). Reconnects with capped exponential backoff and refreshes the access
 * token when the server closes with 4401.
 */
export function useStream(onEvent: (ev: StreamEvent) => void, enabled = true): StreamStatus {
  const [status, setStatus] = useState<StreamStatus>("connecting");
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useEffect(() => {
    if (!enabled) return;
    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let stopped = false;

    const schedule = () => {
      if (stopped) return;
      const delay = Math.min(30_000, 1000 * 2 ** attempt) + Math.random() * 500;
      attempt += 1;
      timer = setTimeout(connect, delay);
    };

    function connect() {
      if (stopped) return;
      setStatus("connecting");
      const proto = window.location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${proto}://${window.location.host}/api/v1/stream`);
      ws.onopen = () => ws?.send(JSON.stringify({ type: "auth", token: getAccessToken() ?? "" }));
      ws.onmessage = (msg) => {
        let ev: StreamEvent;
        try {
          ev = JSON.parse(String(msg.data)) as StreamEvent;
        } catch {
          return;
        }
        if (ev.type === "ready") {
          attempt = 0;
          setStatus("live");
        }
        handler.current(ev);
      };
      ws.onclose = (e) => {
        setStatus("offline");
        if (stopped) return;
        if (e.code === 4401) void refreshSession().then((t) => (t ? schedule() : undefined));
        else schedule();
      };
    }

    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      ws?.close();
    };
  }, [enabled]);

  return status;
}
