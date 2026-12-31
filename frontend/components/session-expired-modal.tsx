"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { LogIn } from "lucide-react";

export function SessionExpiredModal() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function handler() {
      setOpen(true);
    }
    window.addEventListener("session-expired", handler);
    return () => window.removeEventListener("session-expired", handler);
  }, []);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background">
      <div className="w-full max-w-md edge bg-plate p-6">
        <div className="flex flex-col items-start gap-4">
          <h2 className="title text-2xl leading-tight">Session Expired</h2>
          <p className="text-sm text-muted-foreground">
            Your session has expired. Please log in again to continue.
          </p>
          <Button
            onClick={() => (window.location.href = "/login")}
            className="mt-2 w-full"
          >
            Log in
          </Button>
        </div>
      </div>
    </div>
  );
}
