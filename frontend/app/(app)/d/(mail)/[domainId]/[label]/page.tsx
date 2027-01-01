"use client";

import { useParams } from "next/navigation";
import { ThreadListPage } from "@/components/thread-list-page";
import type { Label } from "@/lib/types";

export default function LabelPage() {
  const params = useParams();
  const rawLabel = params.label as string;
  let label = rawLabel;
  try {
    label = decodeURIComponent(rawLabel);
  } catch {
    label = rawLabel;
  }

  return <ThreadListPage label={label as Label} title={label} />;
}
