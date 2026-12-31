"use client";

import { useEffect } from "react";
import { MessagePage } from "@/components/message-page";
import { Button } from "@/components/ui/button";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Root error:", error);
  }, [error]);

  return (
    <MessagePage
      className="h-dvh"
      mark={{ place: "Inboxes", note: "Error" }}
      title="Something went wrong"
      action={<Button className="mt-2" onClick={reset}>Try again</Button>}
    >
      An unexpected error occurred. Please try again.
    </MessagePage>
  );
}
