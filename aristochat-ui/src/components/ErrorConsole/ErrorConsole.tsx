import React, { useEffect, useState } from 'react';
import styles from './ErrorConsole.module.css';

interface ErrorConsoleProps {
  text?: string;
  title?: string;
  defaultOpen?: boolean;
}

// The troubleshooting console shown under a failed call to an agent: what it
// actually answered (HTTP status, request, body) with a copy button, so it can
// be pasted into a ticket as is. Open by default: it only shows up on failure.
// Also the collapsed "Request to reproduce" console (curl + raw request).
export default function ErrorConsole({ text, title = 'Troubleshooting', defaultOpen = true }: ErrorConsoleProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [copied, setCopied] = useState(false);

  useEffect(() => setOpen(defaultOpen), [defaultOpen, text]);

  if (!text) {
    return null;
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text as string);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <details className={styles.console} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={styles.summary}>{title}</summary>
      <div className={styles.bar}>
        <button type="button" className={styles.copy} onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className={styles.body} dir="ltr">
        {text}
      </pre>
    </details>
  );
}
