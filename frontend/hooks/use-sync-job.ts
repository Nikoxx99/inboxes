import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useNotifications } from "@/contexts/notification-context";
import { api } from "@/lib/api";
import type { SyncJob, WSMessage } from "@/lib/types";

const PROGRESS_INTERVAL = 5000;

export function useSyncJob() {
  const { subscribe } = useNotifications();
  const [job, setJob] = useState<SyncJob | null>(null);
  const [error, setError] = useState<string>("");
  const generation = useRef(0);
  const running = job?.status === "pending" || job?.status === "running";
  const jobId = running ? job.id : undefined;

  useEffect(() => {
    if (!jobId) return;
    const current = generation.current;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const data = await api.get<SyncJob>(`/api/sync/${jobId}`);
        if (current !== generation.current) return;
        setJob(data);
        if (data.status === "failed" || data.status === "completed") {
          setError(data.error_message ?? "");
          return;
        }
      } catch {
        // A transient failure can recover on the next poll.
      }
      if (current === generation.current) timer = setTimeout(poll, PROGRESS_INTERVAL);
    };
    timer = setTimeout(poll, PROGRESS_INTERVAL);
    const unsubscribe = subscribe("sync.completed", ({ payload }: WSMessage) => {
      if (current !== generation.current) return;
      ++generation.current;
      clearTimeout(timer);
      setJob(prev => prev && {
        ...prev, status: "completed", phase: "done",
        sent_count: (payload?.sent_count as number) ?? prev.sent_count,
        received_count: (payload?.received_count as number) ?? prev.received_count,
        thread_count: (payload?.thread_count as number) ?? prev.thread_count,
      });
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [jobId, subscribe]);

  useEffect(() => () => { ++generation.current; }, []);

  const load = useCallback(async (id?: string) => {
    const current = ++generation.current;
    setError("");
    setJob(null);
    try {
      const data = id
        ? await api.get<SyncJob>(`/api/sync/${id}`)
        : await api.post<SyncJob>("/api/sync");
      if (current !== generation.current) return null;
      setJob(data);
      return data;
    } catch {
      if (current === generation.current) setError(id ? "Failed to resume sync" : "Failed to start sync");
      return null;
    }
  }, []);

  const startSync = useCallback(() => load(), [load]);
  const resumeJob = useCallback((id: string) => { void load(id); }, [load]);

  const aliasesReady = !!(
    job &&
    (job.phase === "aliases_ready" ||
      job.phase === "importing" ||
      job.phase === "addresses" ||
      job.phase === "done")
  );

  const progress = useMemo(
    () =>
      job
        ? {
            phase: job.phase,
            imported: job.imported,
            total: job.total,
            message:
              job.phase === "scanning" || job.phase === "aliases"
                ? "Scanning emails..."
                : job.phase === "aliases_ready"
                  ? "Addresses discovered - starting import..."
                  : job.phase === "importing" && job.total > 0
                    ? `Importing ${job.imported} of ${job.total} emails`
                    : job.phase === "addresses"
                      ? "Discovering addresses..."
                      : job.phase === "done"
                        ? `Imported ${job.sent_count} sent + ${job.received_count} received into ${job.thread_count} threads`
                        : "Preparing...",
          }
        : null,
    [job?.phase, job?.imported, job?.total, job?.sent_count, job?.received_count, job?.thread_count]
  );

  const result = useMemo(
    () =>
      job && (job.status === "completed" || job.phase === "done")
        ? {
            sent_count: job.sent_count,
            received_count: job.received_count,
            thread_count: job.thread_count,
            address_count: job.address_count,
          }
        : null,
    [job?.status, job?.phase, job?.sent_count, job?.received_count, job?.thread_count, job?.address_count]
  );

  return {
    job,
    error,
    isRunning: running,
    isComplete: job?.status === "completed",
    isFailed: job?.status === "failed",
    aliasesReady,
    progress,
    result,
    startSync,
    resumeJob,
  };
}
