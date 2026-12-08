"use client";

import { useEffect, useState, useCallback } from "react";
import { api } from "../api-client";

// Online means the browser reports a network AND the server answers a lightweight probe.
// navigator.onLine alone is unreliable on captive or LAN-only shop networks.
export function useConnection(intervalMs = 15000) {
  const [online, setOnline] = useState(true);

  const probe = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return setOnline(false);
    try {
      await api("/api/v1/shifts/current");
      setOnline(true);
    } catch {
      setOnline(false);
    }
  }, []);

  useEffect(() => {
    probe();
    const id = setInterval(probe, intervalMs);
    window.addEventListener("online", probe);
    window.addEventListener("offline", () => setOnline(false));
    return () => {
      clearInterval(id);
      window.removeEventListener("online", probe);
    };
  }, [probe, intervalMs]);

  return { online, recheck: probe };
}
