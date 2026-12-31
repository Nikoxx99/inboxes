import { QueryClient, dehydrate, hydrate, type DehydratedState, type QueryKey } from "@tanstack/react-query";
import { ApiError } from "@/lib/api";

const CACHE_KEY = "inboxes-qc";
function persistable(key: QueryKey) {
  return (key[0] === "threads" && ["list", "detail"].includes(String(key[1]))) ||
    (key[0] === "domains" && key[1] === "list" && !!key[2]) ||
    (key[0] === "drafts" && !!key[1]);
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000, // 5 min — safety net if WS is down
      gcTime: 30 * 60 * 1000, // 30 minutes
      refetchOnWindowFocus: true,
      retry: (failureCount, error) => {
        if (error instanceof ApiError && [401, 402, 403, 404].includes(error.status)) return false;
        return failureCount < 1;
      },
    },
  },
});

if (typeof window !== "undefined") {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) {
      const state = JSON.parse(raw) as DehydratedState;
      const queries = state.queries.filter(({queryKey, state}) =>
        Array.isArray(queryKey) && persistable(queryKey) && state.status === "success" &&
        (queryKey[1] !== "list" || (queryKey[0] === "domains"
          ? Array.isArray(state.data)
          : Array.isArray((state.data as { threads?: unknown })?.threads))));
      hydrate(queryClient, { queries, mutations: [] });
    }
  } catch {
    // Storage may be disabled. The next successful write replaces corrupt data.
  }

  let saveTimer: ReturnType<typeof setTimeout>;
  queryClient.getQueryCache().subscribe(event => {
    if (event.type !== "removed" && !(event.type === "updated" && event.action.type === "success")) return;
    if (!persistable(event.query.queryKey)) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        const state = dehydrate(queryClient, {
          shouldDehydrateMutation: () => false,
          shouldDehydrateQuery: q => q.state.status === "success" && persistable(q.queryKey),
        });
        localStorage.setItem(CACHE_KEY, JSON.stringify(state));
      } catch {
        // Quota and storage access are browser-specific.
      }
    }, 2000);
  });
}
