import { cn } from "@/lib/utils";

export function Skeleton({ className }: { className?: string }) {
  return <div data-slot="skeleton" className={cn("animate-pulse", className)} />;
}
