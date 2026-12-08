// Browser fetch wrapper. Throws ApiClientError with the server's message.
// On 401 it refreshes the session once (shared promise, so parallel calls refresh together)
// and retries. If refresh fails, the user is sent to login with a return path.
export class ApiClientError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

export class NetworkError extends Error {}

let refreshing: Promise<boolean> | null = null;

function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    refreshing = fetch("/api/v1/auth/refresh", { method: "POST", credentials: "same-origin" })
      .then((r) => r.ok)
      .catch(() => false)
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

function sendToLogin() {
  if (typeof window === "undefined" || window.location.pathname.startsWith("/login")) return;
  const next = encodeURIComponent(window.location.pathname);
  window.location.href = `/login?next=${next}`;
}

export async function api<T = unknown>(path: string, init?: { method?: string; body?: unknown }, retried = false): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init?.method ?? (init?.body !== undefined ? "POST" : "GET"),
      headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      credentials: "same-origin",
    });
  } catch {
    throw new NetworkError("Network unavailable");
  }

  if (res.status === 401 && !retried && !path.startsWith("/api/v1/auth/")) {
    if (await refreshSession()) return api<T>(path, init, true);
    sendToLogin();
    throw new ApiClientError(401, "Your session has ended. Please sign in again.");
  }

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiClientError(res.status, json?.error?.message ?? `Request failed (${res.status})`, json?.error?.details);
  }
  return json.data as T;
}
