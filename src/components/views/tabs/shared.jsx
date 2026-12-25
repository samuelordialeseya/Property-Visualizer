"use client";
import { useEffect, useRef } from "react";
import { uploadFile, deleteStoredFile } from "@/hooks/useFirestore";
import StoredImage, { openStoredFile } from "@/components/ui/StoredImage";
import { BUTTON } from "@/components/ui/buttonStyles";
import { LABEL } from "@/components/unit/parts";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8]";

export const SELECT =
  `min-h-[42px] rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-[13px] font-semibold text-zinc-700 outline-none transition focus:border-[#2270b8] focus:bg-white cursor-pointer font-['Manrope'] ${FOCUS}`;

/**
 * Uploads for one form. A file that already went up is not sent again when saving is retried.
 * Call keep() once a record points at them. Files that were never kept are removed again when
 * the form closes.
 */
export function useUploads() {
  const uploaded = useRef(new Map());
  useEffect(() => {
    const files = uploaded.current;
    return () => {
      files.forEach(({ ref, kept }) => {
        if (!kept) deleteStoredFile(ref).catch((err) => console.warn("Unused file not removed:", err?.code));
      });
      files.clear();
    };
  }, []);

  const upload = async (path, file, options) => {
    if (!uploaded.current.has(file)) uploaded.current.set(file, { ref: await uploadFile(path, file, options), kept: false });
    return uploaded.current.get(file).ref;
  };
  return { upload, keep: () => uploaded.current.forEach((entry) => { entry.kept = true; }) };
}

export const safeFileName = (file) => (file.name || "file").replace(/[^a-zA-Z0-9.-]/g, "_").slice(-80);

/** Shown instead of an empty list when the records could not be loaded. */
export function LoadProblem({ error, retry }) {
  return (
    <div role="alert" className="mx-auto max-w-md rounded-2xl border border-red-200 bg-white p-6 text-center">
      <p className="text-[14px] font-medium text-zinc-800">{error.message}</p>
      <button type="button" onClick={retry} className={`${BUTTON.secondary} mt-4`}>Try again</button>
    </div>
  );
}

/** Small picture of a saved file. Tapping it opens the whole file. */
export function FileThumb({ file, alt, className = "" }) {
  return (
    <button type="button" onClick={() => openStoredFile(file)} aria-label={`Open ${alt}`} className={`h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-zinc-200 transition hover:opacity-80 cursor-pointer ${FOCUS} ${className}`}>
      <StoredImage src={file} alt="" className="h-full w-full object-cover" />
    </button>
  );
}

/** One choice out of a few, shown as tiles. Real radio buttons underneath, so arrow keys work. */
export function Choices({ legend, name, value, onChange, options, disabled, className = "grid-cols-2" }) {
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className={LABEL}>{legend}</legend>
      <div className={`grid gap-2 ${className}`}>
        {options.map((o) => {
          const selected = value === o.key;
          const off = disabled || o.disabled;
          return (
            <label
              key={o.key}
              className={`relative flex min-h-[42px] flex-col justify-center rounded-xl border px-3 py-2 transition focus-within:ring-2 focus-within:ring-[#2270b8] ${
                selected ? "border-[#2270b8] bg-[#e1ebf4] text-[#0b3860]" : "border-zinc-200 bg-white text-zinc-700"
              } ${off ? "cursor-not-allowed" : "cursor-pointer hover:border-zinc-300"} ${off && !selected ? "opacity-50" : ""} ${o.desc ? "" : "text-center"}`}
            >
              <input type="radio" name={name} value={o.key} checked={selected} disabled={off} onChange={() => onChange(o.key)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
              <span className="text-[13px] font-semibold">{o.label}</span>
              {o.desc && <span className="mt-0.5 text-[12px] leading-snug text-zinc-600">{o.desc}</span>}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/**
 * Tab buttons with the expected roles and arrow keys. The panel of the active tab needs
 * id={`${id}-panel`}, role="tabpanel" and aria-labelledby={`${id}-${active}`}.
 */
export function TabBar({ id, label, tabs, active, onChange, className, tabClass }) {
  const onKeyDown = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const index = tabs.findIndex((t) => t.key === active);
    const next = tabs[(index + step + tabs.length) % tabs.length];
    onChange(next.key);
    document.getElementById(`${id}-${next.key}`)?.focus();
  };
  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className={className}>
      {tabs.map((t) => {
        const selected = t.key === active;
        return (
          <button
            key={t.key}
            id={`${id}-${t.key}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={selected ? `${id}-panel` : undefined}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(t.key)}
            className={`flex min-h-[42px] shrink-0 items-center gap-1.5 whitespace-nowrap transition cursor-pointer font-['Manrope'] ${FOCUS} ${tabClass(selected)}`}
          >
            {t.icon && <span className="shrink-0" aria-hidden="true">{t.icon}</span>}
            {t.label}
            {!!t.badge && (
              <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${selected ? "bg-[#0b3860] text-white" : "bg-zinc-200 text-zinc-700"}`}>{t.badge}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
