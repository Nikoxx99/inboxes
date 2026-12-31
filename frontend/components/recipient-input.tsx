"use client";

import { useState, useRef, useCallback, useEffect, useId } from "react";
import { toast } from "sonner";
import { X } from "lucide-react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface RecipientInputProps {
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

interface Suggestion {
  email: string;
  name?: string;
  count: number;
}

export function RecipientInput({
  value,
  onChange,
  placeholder = "recipient@example.com",
  ariaLabel,
  className,
}: RecipientInputProps) {
  const [inputValue, setInputValue] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestSeqRef = useRef(0);
  const baseId = useId();
  const listboxId = `${baseId}-suggestions`;

  const fetchSuggestions = useCallback(async (query: string) => {
    const seq = ++requestSeqRef.current;
    if (query.length < 2) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }
    try {
      const data = await api.get<Suggestion[]>(
        `/api/contacts/suggest?q=${encodeURIComponent(query)}`
      );
      if (seq !== requestSeqRef.current) return;
      const filtered = (data || []).filter((s) => !value.includes(s.email));
      setSuggestions(filtered);
      setShowSuggestions(filtered.length > 0);
      setSelectedIndex(-1);
    } catch {
      if (seq === requestSeqRef.current) {
        setSuggestions([]);
      }
    }
  }, [value]);

  const addRecipient = useCallback(
    (email: string, options: { focusAfter?: boolean } = {}) => {
      const { focusAfter = true } = options;
      const trimmed = email.trim().toLowerCase();
      if (!trimmed) return;
      if (!EMAIL_REGEX.test(trimmed)) {
        toast.error(`Invalid email: ${trimmed}`);
        return;
      }
      if (!value.includes(trimmed)) {
        onChange([...value, trimmed]);
      }
      setInputValue("");
      setSuggestions([]);
      setShowSuggestions(false);
      if (focusAfter) {
        inputRef.current?.focus();
      }
    },
    [value, onChange]
  );

  const removeRecipient = useCallback(
    (email: string) => {
      onChange(value.filter((v) => v !== email));
    },
    [value, onChange]
  );

  function handleInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const val = e.target.value;

    if (val.endsWith(",") || val.endsWith(";")) {
      const email = val.slice(0, -1).trim();
      if (email && email.includes("@")) {
        addRecipient(email);
        return;
      }
    }

    setInputValue(val);

    if (fetchTimerRef.current) clearTimeout(fetchTimerRef.current);
    fetchTimerRef.current = setTimeout(() => {
      void fetchSuggestions(val.trim());
    }, 200);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" || e.key === "Tab") {
      if (showSuggestions && selectedIndex >= 0 && selectedIndex < suggestions.length) {
        e.preventDefault();
        addRecipient(suggestions[selectedIndex].email);
      } else if (inputValue.trim() && inputValue.includes("@")) {
        e.preventDefault();
        addRecipient(inputValue);
      } else if (e.key === "Tab") {
        return;
      }
    } else if (e.key === "Backspace" && !inputValue && value.length > 0) {
      removeRecipient(value[value.length - 1]);
    } else if (e.key === "ArrowDown" && showSuggestions) {
      e.preventDefault();
      setSelectedIndex((prev) => Math.min(prev + 1, suggestions.length - 1));
    } else if (e.key === "ArrowUp" && showSuggestions) {
      e.preventDefault();
      setSelectedIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === "Escape") {
      if (showSuggestions) e.preventDefault();
      setShowSuggestions(false);
    }
  }

  function handleBlur() {
    if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
    const pendingValue = inputValue;
    blurTimerRef.current = setTimeout(() => {
      if (pendingValue.trim() && pendingValue.includes("@")) {
        addRecipient(pendingValue, { focusAfter: false });
      }
      setShowSuggestions(false);
    }, 150);
  }

  useEffect(() => {
    return () => {
      if (fetchTimerRef.current) clearTimeout(fetchTimerRef.current);
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!showSuggestions) return;
    function handleClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [showSuggestions]);

  return (
    <div ref={containerRef} className="relative flex-1 min-w-0">
      <div
        className={cn(
          "flex flex-wrap items-center gap-1 min-h-[36px] px-1 py-1",
          className
        )}
        onClick={() => inputRef.current?.focus()}
      >
        {value.map((email) => (
          <span
            key={email}
            className="inline-flex items-center gap-1 bg-plate-2 px-2 py-1 text-xs max-w-[260px]"
          >
            <span className="truncate">{email}</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                removeRecipient(email);
              }}
              className="shrink-0 p-0 hover:text-destructive"
              aria-label={`Remove ${email}`}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          type="text"
          value={inputValue}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onBlur={handleBlur}
          onFocus={() => {
            if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
            if (suggestions.length > 0) setShowSuggestions(true);
          }}
          placeholder={value.length === 0 ? placeholder : ""}
          aria-label={ariaLabel || placeholder}
          className="h-7 min-w-[120px] flex-1 border-0 bg-transparent text-sm placeholder:text-muted-foreground focus-visible:outline-none"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showSuggestions && suggestions.length > 0}
          aria-controls={listboxId}
          aria-activedescendant={selectedIndex >= 0 ? `${baseId}-opt-${selectedIndex}` : undefined}
        />
      </div>

      {showSuggestions && suggestions.length > 0 && (
        <div id={listboxId} role="listbox" className="absolute left-0 right-0 top-full z-50 edge max-h-[220px] bg-popover outline outline-1 outline-line overflow-y-auto">
          {suggestions.map((s, i) => (
            <button
              key={s.email}
              id={`${baseId}-opt-${i}`}
              type="button"
              role="option"
              aria-selected={i === selectedIndex}
              onMouseDown={(e) => {
                e.preventDefault();
                if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
                addRecipient(s.email);
              }}
              className={cn(
                "w-full text-left px-3 py-2 text-[13px] hover:bg-accent",
                i === selectedIndex && "bg-accent"
              )}
            >
              <span className="font-medium">{s.email}</span>
              {s.name && (
                <span className="text-muted-foreground ml-2">{s.name}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
