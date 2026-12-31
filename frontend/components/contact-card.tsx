"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { Copy, Check } from "lucide-react";

interface ContactCardProps {
  email: string;
  children: React.ReactNode;
}

const CARD_WIDTH = 300;
const VIEWPORT_PADDING = 8;

function extractAddress(raw: string): string {
  const match = raw.match(/<([^>]+)>/);
  return (match ? match[1] : raw).trim();
}

function getDisplayName(raw: string): string {
  const named = raw.match(/^\s*"?([^"<]+?)"?\s*</)?.[1]?.trim();
  if (named) return named;
  const address = extractAddress(raw);
  const local = address.split("@")[0] || address;
  return local
    .replace(/[._-]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function getInitials(raw: string): string {
  const display = getDisplayName(raw);
  return (display.charAt(0) || extractAddress(raw).charAt(0) || "?").toUpperCase();
}

export function ContactCard({ email, children }: ContactCardProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const address = extractAddress(email);
  const displayName = getDisplayName(email);

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (
        cardRef.current &&
        !cardRef.current.contains(e.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(e.target as Node)
      ) {
        close();
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    }
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open, close]);

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable or permission denied
    }
  }

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const toggle = useCallback(
    (e: React.MouseEvent | React.KeyboardEvent) => {
      e.stopPropagation();
      e.preventDefault();
      if (!open && triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect();
        const maxLeft = Math.max(VIEWPORT_PADDING, window.innerWidth - CARD_WIDTH - VIEWPORT_PADDING);
        const clampedLeft = Math.min(Math.max(VIEWPORT_PADDING, rect.left), maxLeft);
        setPos({
          top: rect.bottom + window.scrollY + 4,
          left: clampedLeft + window.scrollX,
        });
      }
      setOpen((v) => !v);
    },
    [open]
  );

  return (
    <span className="relative inline-block">
      <span
        ref={triggerRef}
        role="button"
        tabIndex={0}
        onClick={toggle}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") toggle(e);
        }}
        className="hover:underline cursor-pointer text-left"
      >
        {children}
      </span>

      {open &&
        pos &&
        createPortal(
          <div
            ref={cardRef}
            style={{ position: "absolute", top: pos.top, left: pos.left }}
            className="edge z-50 w-[300px] max-w-[calc(100vw-16px)] bg-popover p-4 outline outline-1 outline-line"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center bg-foreground font-cond text-xl font-medium text-background">
                {getInitials(email)}
              </div>
              <div className="flex-1 min-w-0">
                <p className="truncate text-sm font-bold">
                  {displayName}
                </p>
                <p className="text-xs text-muted-foreground truncate">
                  {address}
                </p>
              </div>
            </div>
            <div className="mt-3 border-t pt-2">
              <button
                type="button"
                onClick={handleCopy}
                className="flex items-center gap-2 text-xs lowercase text-muted-foreground hover:text-foreground w-full px-1 py-1.5 hover:bg-plate-2 transition-colors"
              >
                {copied ? (
                  <Check className="h-3 w-3 text-success" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                {copied ? "Copied!" : "Copy email address"}
              </button>
            </div>
          </div>,
          document.body
        )}
    </span>
  );
}
