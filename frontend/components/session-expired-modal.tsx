"use client";

import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

export function SessionExpiredModal() {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function handler() {
      setOpen(true);
    }
    window.addEventListener("session-expired", handler);
    return () => window.removeEventListener("session-expired", handler);
  }, []);

  useEffect(() => {
    if (open) buttonRef.current?.focus();
  }, [open]);

  if (!open) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="session-expired-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-background"
    >
      <div className="w-full max-w-md edge bg-plate p-6">
        <div className="flex flex-col items-start gap-4">
          <h2 id="session-expired-title" className="title text-2xl leading-tight">
            Session Expired
          </h2>
          <p className="text-sm text-muted-foreground">
            Your session has expired. Please log in again to continue.
          </p>
          <Button
            ref={buttonRef}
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
