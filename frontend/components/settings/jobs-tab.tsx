"use client";

import { useState, useEffect } from "react";
import { api } from "@/lib/api";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

interface EmailJob {
  id: string;
  job_type: string;
  status: string;
  email_id?: string;
  thread_id?: string;
  error_message?: string;
  attempts: number;
  created_at: string;
  updated_at: string;
}

export function JobsTab() {
  const [jobs, setJobs] = useState<EmailJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    setLoading(true);
    api
      .get<{ jobs: EmailJob[] }>("/api/admin/jobs")
      .then((data) => setJobs(data.jobs || []))
      .catch(() => setError("Failed to load jobs"))
      .finally(() => setLoading(false));
  }, []);

  const statusColor = (s: string) => {
    switch (s) {
      case "completed": return "bg-plate-2 text-success";
      case "failed": return "bg-plate-2 text-destructive";
      case "pending": return "bg-plate-2 text-warning";
      case "processing": return "bg-plate-2 text-foreground";
      default: return "bg-muted text-muted-foreground";
    }
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="py-8">
          <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Spinner /> Loading jobs...
          </div>
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">{error}</CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Email Jobs</CardTitle>
        <CardDescription>Recent email sending jobs for your organization</CardDescription>
      </CardHeader>
      <CardContent>
        {jobs.length === 0 ? (
          <p className="text-sm text-muted-foreground">No jobs found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="px-3 py-2 font-medium">Type</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Attempts</th>
                  <th className="px-3 py-2 font-medium">Created</th>
                  <th className="px-3 py-2 font-medium">Error</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.id} className="border-t">
                    <td className="px-3 py-2 font-mono text-xs">{job.job_type}</td>
                    <td className="px-3 py-2">
                      <span className={cn("inline-block px-2 py-0.5 text-xs font-medium", statusColor(job.status))}>
                        {job.status}
                      </span>
                    </td>
                    <td className="px-3 py-2">{job.attempts}</td>
                    <td className="px-3 py-2 text-muted-foreground text-xs">
                      {new Date(job.created_at).toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-xs text-destructive max-w-[200px] truncate">
                      {job.error_message || "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
