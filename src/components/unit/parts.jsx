"use client";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/ui/Toast";

export const LABEL = "mb-1 block text-[11px] font-bold tracking-[0.06em] text-zinc-600 uppercase font-['Manrope']";
const CONTROL =
  "w-full min-h-[42px] rounded-xl border bg-white px-3 py-2 text-[14px] text-zinc-900 outline-none transition focus:border-[#2270b8] focus-visible:ring-2 focus-visible:ring-[#2270b8]/40";

const BUTTON_BASE =
  "press-scale inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-3 text-[13px] font-semibold font-['Manrope'] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8]";
// Quiet buttons inside cards. Dialog footers use BUTTON from ui/buttonStyles.
export const CARD_BUTTON = {
  plain: `${BUTTON_BASE} border border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50`,
  pay: `${BUTTON_BASE} bg-green-700 text-white hover:bg-green-800`,
  text: `${BUTTON_BASE} text-[#0b3860] hover:bg-[#e1ebf4]`,
  danger: `${BUTTON_BASE} text-red-700 hover:bg-red-50`,
};

/** Read-only label and value. */
export function Fact({ label, className = "", children }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <dt className="mb-0.5 text-[11px] font-bold tracking-[0.06em] text-zinc-500 uppercase">{label}</dt>
      <dd className="text-[14px] font-medium text-zinc-900 break-words">{children || <span className="font-normal text-zinc-500">Not set</span>}</dd>
    </div>
  );
}

export function SectionTitle({ children, action }) {
  return (
    <div className="flex min-h-[42px] items-center justify-between gap-3">
      <h3 className="text-[12px] font-bold tracking-[0.06em] text-zinc-600 uppercase">{children}</h3>
      {action}
    </div>
  );
}

export const EmptyNote = ({ children }) => (
  <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-4 py-4 text-center text-[13px] text-zinc-600">{children}</div>
);

/** Label, control, hint and error tied together. `as` is "input", "select" or "textarea". */
export function FormField({ id, label, error, hint, as: Control = "input", className = "", ...props }) {
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ") || undefined;
  return (
    <div className={`min-w-0 ${className}`}>
      <label htmlFor={id} className={LABEL}>{label}</label>
      <Control
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`${CONTROL} ${error ? "border-red-600" : "border-zinc-300"} ${Control === "textarea" ? "resize-none" : ""}`}
        {...props}
      />
      {error && <p id={`${id}-error`} className="mt-1 text-[12px] font-medium text-red-700">{error}</p>}
      {hint && <p id={`${id}-hint`} className="mt-1 text-[12px] leading-snug text-zinc-600">{hint}</p>}
    </div>
  );
}

/** Bills and rent nearly always have centavos, which a plain number input refuses. */
export const MoneyField = (props) => (
  <FormField type="number" min="0" step="0.01" inputMode="decimal" placeholder="0.00" autoComplete="off" {...props} />
);

/** Image picker. `value` is { file, url } or null, url being a preview to show right away. */
export function PhotoInput({ id, label, value, onChange, disabled, children }) {
  const inputRef = useRef(null);
  const [problem, setProblem] = useState(null);
  const latest = useRef(value);
  useEffect(() => { latest.current = value; });
  useEffect(() => () => { if (latest.current) URL.revokeObjectURL(latest.current.url); }, []);

  const pick = (file) => {
    if (value) URL.revokeObjectURL(value.url);
    // "accept" is only a suggestion on a computer. Some HEIC photos arrive without a type.
    const wrongKind = !!file?.type && !file.type.startsWith("image/");
    setProblem(wrongKind ? "Please choose a photo, such as a JPG or a screenshot." : null);
    if (wrongKind) { inputRef.current.value = ""; file = null; }
    onChange(file ? { file, url: URL.createObjectURL(file) } : null);
  };

  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}</label>
      <div className="flex items-center gap-3">
        {children}
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept="image/*"
          disabled={disabled}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${id}-error` : undefined}
          onChange={(e) => pick(e.target.files?.[0] || null)}
          className="min-w-0 flex-1 text-[12px] text-zinc-700 cursor-pointer file:mr-2 file:min-h-[42px] file:cursor-pointer file:rounded-xl file:border-0 file:bg-zinc-200 file:px-3 file:text-[13px] file:font-semibold file:text-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8] rounded-xl"
        />
        {value && (
          <button type="button" className={CARD_BUTTON.text} disabled={disabled} onClick={() => { inputRef.current.value = ""; pick(null); }}>
            Remove
          </button>
        )}
      </div>
      {problem && <p id={`${id}-error`} role="alert" className="mt-1 text-[12px] font-medium text-red-700">{problem}</p>}
    </div>
  );
}

/** `progress` runs from 0 to 1; null hides it. */
export function UploadProgress({ progress, label }) {
  if (progress === null) return null;
  const percent = Math.round(progress * 100);
  return (
    <div>
      <div className="mb-1 text-[12px] font-medium text-zinc-700 tabular-nums">{label} {percent}%</div>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-1.5 overflow-hidden rounded-full bg-zinc-200">
        <div className="h-full origin-left rounded-full bg-[#2270b8] transition-transform duration-150" style={{ transform: `scaleX(${progress})` }} />
      </div>
    </div>
  );
}

export const FormError = ({ children }) =>
  children ? (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-medium leading-snug text-red-800">{children}</div>
  ) : null;

// Our own errors carry a sentence for the owner; Firebase's are for developers.
export function saveErrorText(err) {
  if (err?.name !== "FirebaseError") {
    return err?.code && err.message ? err.message : "Something went wrong and nothing was saved. Please try again.";
  }
  if (err.code === "permission-denied") return "You don't have access to change this unit.";
  if (err.code === "unavailable" || err.code === "deadline-exceeded") {
    return "Can't reach the server, so this wasn't saved. Check your internet connection and try again.";
  }
  return "Something went wrong and this wasn't saved. Please try again.";
}

/**
 * Runs one save at a time and keeps its state. `run(work)` resolves to true when it worked.
 * setBusy tells the panel, which must not close halfway through.
 */
export function useSave(setBusy, { errorToast = false } = {}) {
  const [state, setState] = useState({ saving: false, error: null, progress: null });
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const run = async (work) => {
    if (running.current) return false;
    running.current = true;
    setState({ saving: true, error: null, progress: null });
    setBusy?.(true);
    try {
      // A transaction needs the server and would only keep the person waiting
      if (navigator.onLine === false) {
        throw Object.assign(new Error("You're offline, so this wasn't saved. Connect to the internet and try again."), { code: "offline" });
      }
      await work((progress) => setState((s) => ({ ...s, progress })));
      setState({ saving: false, error: null, progress: null });
      return true;
    } catch (err) {
      console.warn("Unit panel save failed:", err);
      const error = saveErrorText(err);
      setState({ saving: false, error, progress: null });
      // In the 3D view another unit may have been opened meanwhile
      if (errorToast || !mounted.current) toast.error(error);
      return false;
    } finally {
      running.current = false;
      setBusy?.(false);
    }
  };

  const setError = (error) => setState((s) => ({ ...s, error }));
  return { ...state, run, setError };
}
