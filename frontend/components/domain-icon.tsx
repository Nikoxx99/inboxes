"use client";

import { cn, getInitials } from "@/lib/utils";

interface DomainIconProps {
  domain: string;
  active?: boolean;
  hasUnread?: boolean;
  status?: string;
  size?: "sm" | "md" | "lg";
  /** Set for an inbox outside the current workspace: named in the label, and quieter. */
  workspace?: string;
  onClick?: () => void;
}

const sizeClasses = {
  sm: "h-8 w-8 text-sm",
  md: "h-11 w-11 text-xl",
  lg: "h-16 w-16 text-3xl",
};

export function DomainIcon({
  domain,
  active = false,
  hasUnread = false,
  status,
  size = "md",
  workspace,
  onClick,
}: DomainIconProps) {
  const degraded = status === "disconnected" || status === "pending";
  const statusLabel =
    status === "disconnected"
      ? " (disconnected)"
      : status === "pending"
        ? " (pending verification)"
        : "";
  return (
    <div className="relative group">
      <button
        onClick={onClick}
        className={cn(
          "flex items-center justify-center font-cond font-medium uppercase leading-none tracking-wide transition-colors duration-150",
          sizeClasses[size],
          active
            ? "bg-foreground text-background"
            : workspace
              ? "bg-plate text-muted-foreground hover:bg-line hover:text-foreground"
              : "bg-plate-2 text-foreground hover:bg-line",
          degraded && !active && "text-muted-foreground",
          status === "disconnected" && !active && "line-through"
        )}
        title={domain + statusLabel + (workspace ? ` · ${workspace}` : "")}
      >
        {getInitials(domain)}
      </button>

      {/* Status mark: disconnected wins over pending, which wins over unread */}
      {status === "disconnected" ? (
        <div
          className="absolute -bottom-1 -right-1 h-3 w-3 border-2 border-background bg-destructive"
          aria-label={`${domain} is disconnected`}
        />
      ) : status === "pending" ? (
        <div
          className="absolute -bottom-1 -right-1 h-3 w-3 border-2 border-background bg-warning"
          aria-label={`${domain} is pending verification`}
        />
      ) : hasUnread ? (
        <div className="absolute -right-1 -top-1 h-3.5 w-3.5 border-2 border-background bg-ink" />
      ) : null}
    </div>
  );
}
