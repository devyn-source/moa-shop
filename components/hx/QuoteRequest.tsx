"use client";

import { useState } from "react";
import { inquiryUrl } from "./Bespoke";
import css from "./QuoteRequest.module.css";

// Keep the order on the customer's device. They can choose which details
// to paste in the project form. No files or private URLs in tracking tags.
export function QuoteRequest({ summary, from, selection }: {
  summary: string; from: string; selection?: string;
}) {
  const [copied, setCopied] = useState<string>();
  const [manual, setManual] = useState(false);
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
    <a className={css.go} href={href} target="_blank" rel="noopener">Request a quote</a>
    <button type="button" onClick={copy} aria-live="polite">
      {copied === summary ? "Order details copied" : "Copy order details"}
    </button>
    {manual && <textarea aria-label="Order details" readOnly rows={4} value={summary} onFocus={e => e.target.select()} />}
    <p>Paste the details into “Tell us about it” on the project form. We’ll confirm the cost and delivery date before you pay.</p>
  </div>;
}
