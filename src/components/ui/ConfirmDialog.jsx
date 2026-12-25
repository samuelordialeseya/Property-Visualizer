"use client";
import { useEffect, useState } from "react";
import Dialog from "@/components/ui/Dialog";
import { BUTTON } from "@/components/ui/buttonStyles";

let ask = null;

/**
 * In-app replacement for window.confirm. Resolves to true or false.
 *
 *   if (!(await confirmDialog({
 *     title: "Delete this bill?",
 *     message: "December 2026, ₱8,070. This can't be undone.",
 *     confirmLabel: "Delete bill",
 *     tone: "danger",
 *   }))) return;
 *
 * Also takes a plain string. `message` may be JSX.
 */
export function confirmDialog(options) {
  const request = typeof options === "string" ? { title: options } : options || {};
  // No provider on this page: the browser's own dialog is still better than doing it unasked
  if (!ask) return Promise.resolve(window.confirm([request.title, typeof request.message === "string" && request.message].filter(Boolean).join("\n\n")));
  return ask(request);
}

export function ConfirmProvider({ children }) {
  // A queue, so a second question waits for the first instead of replacing it
  const [queue, setQueue] = useState([]);
  const current = queue[0];

  useEffect(() => {
    ask = (request) =>
      new Promise((resolve) => setQueue((q) => [...q, { ...request, resolve, key: Math.random() }]));
    return () => { ask = null; };
  }, []);

  const answer = (value) => {
    current.resolve(value);
    setQueue((q) => q.filter((r) => r !== current));
  };

  return (
    <>
      {children}
      {current && (
        <Dialog
          key={current.key}
          open
          role="alertdialog"
          size="sm"
          title={current.title || "Are you sure?"}
          onClose={() => answer(false)}
          footer={
            <>
              {/* Focus starts on the safe answer when the action destroys something */}
              <button type="button" className={BUTTON.secondary} onClick={() => answer(false)} data-autofocus={current.tone === "danger" ? "" : undefined}>
                {current.cancelLabel || "Cancel"}
              </button>
              <button
                type="button"
                className={current.tone === "danger" ? BUTTON.danger : BUTTON.primary}
                onClick={() => answer(true)}
                data-autofocus={current.tone === "danger" ? undefined : ""}
              >
                {current.confirmLabel || "Continue"}
              </button>
            </>
          }
        >
          {current.message && <div className="text-[14px] leading-relaxed text-zinc-700">{current.message}</div>}
        </Dialog>
      )}
    </>
  );
}
