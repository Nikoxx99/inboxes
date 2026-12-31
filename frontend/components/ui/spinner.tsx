import { cn } from "@/lib/utils";

export function Spinner({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "spinner h-4 w-4 shrink-0",
        className
      )}
    />
  );
}
