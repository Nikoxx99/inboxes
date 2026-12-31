import { getWorkspaceId, setWorkspaceId } from "@/lib/workspace";

// In local dev, NEXT_PUBLIC_API_URL points to backend (http://localhost:8080).
// In production behind a reverse proxy, both frontend and API share the same domain,
// so we use relative paths (empty string).
const API_URL = process.env.NEXT_PUBLIC_API_URL || "";

// apiUrl builds an absolute backend URL for plain links (e.g. downloads)
// that bypass fetch. Links cannot send headers, so the workspace travels in
// the query string.
export function apiUrl(path: string): string {
  const workspaceId = getWorkspaceId();
  if (!workspaceId) return `${API_URL}${path}`;
  return `${API_URL}${path}${path.includes("?") ? "&" : "?"}workspace_id=${workspaceId}`;
}

function workspaceHeader(workspaceId = getWorkspaceId()): Record<string, string> {
  return workspaceId ? { "X-Workspace-ID": workspaceId } : {};
}

// Module-level flag to suppress cascading 401 API calls once session expires
let sessionExpired = false;
let sessionVersion = 0;

interface FetchOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  signal?: AbortSignal;
  // Session probes (e.g. "am I logged in?" checks on auth pages) must not
  // trip the global 401 latch — an expected 401 there would block all
  // later calls, including the login POST itself.
  noLatch?: boolean;
  // Workspace to query instead of the one this tab is in.
  workspaceId?: string;
}

async function request<T = unknown>(
  path: string,
  opts?: FetchOptions
): Promise<T> {
  const { body, headers, noLatch, workspaceId, ...rest } = opts || {};
  // Auth endpoints are exempt from the latch in both directions: a failed
  // login is a 401 that must reach the user as "invalid credentials", and
  // a successful login must always be able to reach the network.
  const latchExempt = noLatch || path.startsWith("/api/auth/");

  if (sessionExpired && !latchExempt) {
    throw new ApiError(401, "Session expired");
  }
  const version = sessionVersion;
  const requestedWorkspace = workspaceId ?? getWorkspaceId();
  const res = await fetch(`${API_URL}${path}`, {
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      ...(path.startsWith("/api/auth/") ? {} : workspaceHeader(workspaceId)),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
    ...rest,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));

    // Global 401 interceptor — show session expired modal instead of hard redirect
    if (res.status === 401) {
      if (latchExempt || version !== sessionVersion || rest.signal?.aborted) {
        throw new ApiError(401, err.error || "unauthorized", err.code);
      }
      if (!sessionExpired) {
        sessionExpired = true;
        window.dispatchEvent(new CustomEvent("session-expired"));
      }
      throw new ApiError(401, "Session expired");
    }

    // Global 402 interceptor — dispatch event for payment wall
    if (res.status === 402) {
      window.dispatchEvent(new CustomEvent("payment-required"));
    }

    // Access to this tab's workspace ended. Start over in the session's own.
    if (err.code === "workspace_unavailable" && !workspaceId && requestedWorkspace && requestedWorkspace === getWorkspaceId() && version === sessionVersion) {
      setWorkspaceId("");
      window.location.href = "/d";
    }

    throw new ApiError(res.status, err.error || res.statusText, err.code);
  }

  if (rest.method === "POST" && [
    "/api/auth/login", "/api/auth/logout", "/api/auth/signup",
    "/api/auth/verify-email", "/api/auth/claim", "/api/orgs",
  ].includes(path)) {
    sessionVersion++;
    sessionExpired = false;
    setWorkspaceId("");
  }

  if (res.status === 204) return undefined as T;
  return res.json();
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const api = {
  get: <T = unknown>(path: string, opts?: { signal?: AbortSignal; noLatch?: boolean; workspaceId?: string }) =>
    request<T>(path, opts),
  post: <T = unknown>(path: string, body?: unknown, opts?: { signal?: AbortSignal; workspaceId?: string }) =>
    request<T>(path, { method: "POST", body, ...opts }),
  patch: <T = unknown>(path: string, body?: unknown, opts?: { signal?: AbortSignal; workspaceId?: string }) =>
    request<T>(path, { method: "PATCH", body, ...opts }),
  delete: <T = unknown>(path: string, opts?: { signal?: AbortSignal; workspaceId?: string }) =>
    request<T>(path, { method: "DELETE", ...opts }),
};

export function uploadFile(path: string, formData: FormData) {
  if (sessionExpired) {
    return Promise.reject(new ApiError(401, "Session expired"));
  }

  return fetch(`${API_URL}${path}`, {
    method: "POST",
    credentials: "include",
    headers: { "X-Requested-With": "XMLHttpRequest", ...workspaceHeader() },
    body: formData,
  }).then(async (res) => {
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));

      if (res.status === 401) {
        if (!sessionExpired) {
          sessionExpired = true;
          window.dispatchEvent(new CustomEvent("session-expired"));
        }
        throw new ApiError(401, "Session expired");
      }
      if (res.status === 402) {
        window.dispatchEvent(new CustomEvent("payment-required"));
      }

      throw new ApiError(res.status, err.error || res.statusText);
    }
    return res.json();
  });
}

// uploadFileWithProgress uploads via XMLHttpRequest so byte progress can be
// reported. onProgress receives 0-100.
export function uploadFileWithProgress(
  path: string,
  formData: FormData,
  onProgress?: (percent: number) => void
): Promise<{ id: string; filename: string; content_type: string; size: number }> {
  if (sessionExpired) {
    return Promise.reject(new ApiError(401, "Session expired"));
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}${path}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader("X-Requested-With", "XMLHttpRequest");
    for (const [name, value] of Object.entries(workspaceHeader())) {
      xhr.setRequestHeader(name, value);
    }

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          reject(new ApiError(xhr.status, "Invalid server response"));
        }
        return;
      }
      let message = xhr.statusText;
      try {
        const parsed = JSON.parse(xhr.responseText);
        if (parsed.error) message = parsed.error;
      } catch {
        // keep statusText
      }
      if (xhr.status === 401) {
        if (!sessionExpired) {
          sessionExpired = true;
          window.dispatchEvent(new CustomEvent("session-expired"));
        }
        reject(new ApiError(401, "Session expired"));
        return;
      }
      if (xhr.status === 402) {
        window.dispatchEvent(new CustomEvent("payment-required"));
      }
      reject(new ApiError(xhr.status, message));
    };
    xhr.onerror = () => reject(new ApiError(0, "Network error"));
    xhr.send(formData);
  });
}
