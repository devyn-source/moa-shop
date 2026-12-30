"use client";

import { useEffect, useRef, useState } from "react";
import { inquiryUrl } from "./Bespoke";
import css from "./QuoteRequest.module.css";

// Keep the order on the customer's device. They can choose which details
// to paste in the project form. No files or private URLs in tracking tags.
export function QuoteRequest({ summary, from, selection }: {
  summary: string; from: string; selection?: string;
}) {
  const [copied, setCopied] = useState<string>();
  const [manual, setManual] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (manual) {
      field.current?.focus();
      field.current?.select();
    }
  }, [manual]);
  const href = inquiryUrl(from) + (selection ? "&utm_content=" + encodeURIComponent(selection) : "");
  async function copy() {
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(summary);
      setManual(false);
    } catch {
      setManual(true);
    }
  }
  return <div className={css.request}>
    <a className={css.go} href={href} target="_blank" rel="noopener">
      Request a quote
      <svg width="15" height="15" viewBox="0 0 15 15" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
        <path d="M2 13 13 2M3 2h10v10"/>
      </svg>
    </a>
    <button type="button" onClick={copy} aria-live="polite">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.45" aria-hidden>
        {copied === summary ? <path d="M1 8l5 5 9-10"/> : <path d="M5.5 5.5h9v9h-9zM10.5 3.5v-2h-9v9h2"/>}
      </svg>
      {copied === summary ? "Order details copied" : "Copy order details"}
    </button>
    {manual && <textarea ref={field} aria-label="Order details" readOnly rows={4} value={summary} onFocus={e => e.target.select()} />}
    <p>{manual && "Copy the selected text. "}Paste the details into “Tell us about it” on the project form. We’ll confirm pricing and delivery before you pay.</p>
  </div>;
}
