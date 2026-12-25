"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { ICON_BUTTON } from "@/components/ui/buttonStyles";

const MAX_VISIBLE = 3;
const DURATION = { success: 4000, info: 5000, error: 9000 };

const TONES = {
  success: { icon: CheckCircle2, color: "text-emerald-700" },
  info: { icon: Info, color: "text-[#2270b8]" },
  error: { icon: AlertCircle, color: "text-red-700" },
};

let toasts = [];
const EMPTY = [];
const listeners = new Set();
const update = (next) => {
  toasts = next;
  listeners.forEach((notify) => notify());
};
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const dismissToast = (id) => update(toasts.filter((t) => t.id !== id));

/**
 * Short message at the bottom of the screen. Returns an id for dismissToast().
 *
 *   toast("Tenant saved");
 *   toast.error("The bill wasn't saved. Check your connection and try again.");
 *   toast("Bill deleted", { action: { label: "Undo", onClick: restore } });
 *   toast.info("Waiting for a connection", { duration: 0 });   // stays until dismissed
 */
export function toast(message, { tone = "success", duration, action } = {}) {
  const id = Math.random().toString(36).slice(2);
  const item = { id, message, tone, action, duration: duration ?? DURATION[tone] };
  // The same message again restarts it rather than stacking a copy
  update([...toasts.filter((t) => t.message !== message), item].slice(-MAX_VISIBLE));
  return id;
}
toast.success = (message, options) => toast(message, { ...options, tone: "success" });
toast.error = (message, options) => toast(message, { ...options, tone: "error" });
toast.info = (message, options) => toast(message, { ...options, tone: "info" });

export function ToastProvider({ children }) {
  const items = useSyncExternalStore(subscribe, () => toasts, () => EMPTY);
  const isClient = useSyncExternalStore(subscribe, () => true, () => false);

  return (
    <>
      {children}
      {isClient && createPortal(
        // Always in the page: a live region only speaks for messages added after it exists.
        // Sits above the phone navigation and dialogs, on the left so it never covers the Save
        // button of a drawer.
        <div
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 bottom-0 z-[1100] flex flex-col items-center gap-2 px-3 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:items-start md:px-6 md:pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] print:hidden"
        >
          {items.map((t) => <ToastCard key={t.id} item={t} />)}
        </div>,
        document.body
      )}
    </>
  );
}

function ToastCard({ item }) {
  const { id, message, tone, action, duration } = item;
  const [held, setHeld] = useState(false);
  const { icon: Icon, color } = TONES[tone] || TONES.info;

  // Holding a pointer or keyboard focus on it leaves enough time to read or press the action
  useEffect(() => {
    if (!duration || held) return;
    const timer = setTimeout(() => dismissToast(id), duration);
    return () => clearTimeout(timer);
  }, [id, duration, held]);

  return (
    <div
      role={tone === "error" ? "alert" : undefined}
      onPointerEnter={(e) => { if (e.pointerType === "mouse") setHeld(true); }}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className="pointer-events-auto flex w-full max-w-[420px] items-center gap-3 rounded-2xl border border-zinc-200 bg-white py-1.5 pl-4 pr-1.5 font-sans text-zinc-900 shadow-[var(--shadow-modal)] animate-fade-up"
    >
      <Icon size={18} className={`shrink-0 ${color}`} aria-hidden="true" />
      <div className="min-w-0 flex-1 py-2 text-[13px] font-medium leading-snug break-words">{message}</div>
      {action && (
        <button
          type="button"
          onClick={() => { dismissToast(id); action.onClick(); }}
          className="min-h-[42px] shrink-0 rounded-xl px-3 text-[13px] font-semibold text-[#0b3860] transition duration-150 hover:bg-[#e1ebf4] active:scale-95 motion-reduce:active:scale-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8]"
        >
          {action.label}
        </button>
      )}
      <button type="button" onClick={() => dismissToast(id)} aria-label="Dismiss message" className={ICON_BUTTON}>
        <X size={16} />
      </button>
    </div>
  );
}
