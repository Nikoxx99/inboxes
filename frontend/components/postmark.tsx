"use client";

import { useEffect, useId, useState } from "react";
import { cn } from "@/lib/utils";

interface PostmarkProps {
  /** Ring text, top half. */
  place?: string;
  /** Ring text, bottom half. */
  note?: string;
  className?: string;
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** A cancellation mark with today's date, for the pages and states with nothing to read. */
export function Postmark({ place = "Inboxes", note, className }: PostmarkProps) {
  const id = useId();
  // The date is the reader's, so it is only known in the browser.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => setNow(new Date()), []);

  const top = place.toUpperCase();
  const topSize = Math.min(21, Math.max(9, 330 / Math.max(top.length, 1)));

  return (
    <svg viewBox="0 0 420 220" className={cn("postmark", className)} aria-hidden="true">
      <defs>
        <path id={`${id}t`} d="M 32 110 A 78 78 0 0 1 188 110" />
        <path id={`${id}b`} d="M 18 110 A 92 92 0 0 0 202 110" />
      </defs>
      <g fill="none" stroke="currentColor">
        <circle cx="110" cy="110" r="102" strokeWidth="6" />
        <circle cx="110" cy="110" r="66" strokeWidth="2.5" />
        {[0, 1, 2, 3, 4].map((i) => (
          <path
            key={i}
            strokeWidth="6"
            d={`M ${[222, 214, 212, 214, 222][i]} ${62 + i * 24} q 16 -16 32 0 t 32 0 t 32 0 t 32 0 t 32 0 t 32 0`}
          />
        ))}
      </g>
      <text fontSize={topSize} letterSpacing="2.5" textAnchor="middle">
        <textPath href={`#${id}t`} startOffset="50%">{top}</textPath>
      </text>
      {note && (
        <text fontSize="17" letterSpacing="2.5" textAnchor="middle">
          <textPath href={`#${id}b`} startOffset="50%">{note.toUpperCase()}</textPath>
        </text>
      )}
      {now && (
        <>
          <text className="date" x="110" y="112" fontSize="46" textAnchor="middle">
            {now.getDate()} {MONTHS[now.getMonth()]}
          </text>
          <text x="110" y="142" fontSize="24" letterSpacing="4" textAnchor="middle">
            {now.getFullYear()}
          </text>
        </>
      )}
    </svg>
  );
}
