"use client";
import { useEffect, useRef, useState } from "react";
import { Check, ListChecks, RotateCcw, X } from "lucide-react";
import { watchDemoWrites } from "@/lib/demo/memoryFirestore";
import { confirmDialog } from "@/components/ui/ConfirmDialog";

const TASKS = [
  { id: "model", title: "Turn a building around in 3D", hint: "Open Sampaguita Residences, then 3D View. Drag to turn it, tap a room to see who lives there." },
  { id: "payment", title: "Record a payment", hint: "Pick a unit in red, open its bills and mark one as paid." },
  { id: "repair", title: "Report a repair", hint: "Open a property, go to Maintenance and add a ticket." },
  { id: "file", title: "Add a photo or document", hint: "Try it with any picture. It stays in this browser." },
];

const paidBills = (unit) => (unit?.payment_history || []).filter((s) => s.is_paid).length;
const demoFiles = (record) => (JSON.stringify(record || {}).match(/fsfile:demo\//g) || []).length;

// Which task, if any, a saved change completes
const tasksDoneBy = ({ path, before, after }) => {
  if (!after) return [];
  const done = [];
  if (path.includes("/units/") && before && paidBills(after) > paidBills(before)) done.push("payment");
  if (path.startsWith("maintenance/") && !before) done.push("repair");
  if (demoFiles(after) > demoFiles(before)) done.push("file");
  return done;
};

const barButton =
  "inline-flex h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl px-3 text-[13px] font-semibold text-white transition duration-150 hover:bg-white/10 active:scale-95 motion-reduce:active:scale-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#479de9]";

export default function DemoBar({ turnedModel, onReset }) {
  const [saved, setSaved] = useState([]);
  const [open, setOpen] = useState(false);
  const listRef = useRef(null);
  const toggleRef = useRef(null);

  useEffect(() => watchDemoWrites((change) => {
    const done = tasksDoneBy(change);
    if (done.length) setSaved((list) => [...new Set([...list, ...done])]);
  }), []);

  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (e) => {
      if (!listRef.current?.contains(e.target) && !toggleRef.current?.contains(e.target)) setOpen(false);
    };
    const closeOnEscape = (e) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      toggleRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  const done = turnedModel ? [...saved, "model"] : saved;

  const reset = async () => {
    setOpen(false);
    const sure = await confirmDialog({
      title: "Start the demo over?",
      message: "Everything you changed goes back to the sample data.",
      confirmLabel: "Start over",
    });
    if (sure) onReset();
  };

  return (
    <div className="relative z-50 shrink-0 bg-[#0b3860] font-sans text-white pt-[env(safe-area-inset-top,0px)] print:hidden">
      <div className="flex h-[50px] items-center gap-1 pl-4 pr-1.5">
        <p className="min-w-0 flex-1 truncate text-[13px] font-medium text-[#c3d7e9]">
          <strong className="font-bold text-white">Demo</strong>
          <span className="hidden sm:inline"> with sample data. Nothing you change is saved.</span>
        </p>
        <button
          ref={toggleRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="demo-tasks"
          className={barButton}
        >
          <ListChecks size={17} aria-hidden="true" />
          <span className="hidden sm:inline">Things to try</span>
          <span className="tabular-nums text-[#c3d7e9]" aria-label={`${done.length} of ${TASKS.length} done`}>
            {done.length}/{TASKS.length}
          </span>
        </button>
        <button type="button" onClick={reset} aria-label="Start the demo over" className={barButton}>
          <RotateCcw size={16} aria-hidden="true" />
          <span className="hidden md:inline">Reset</span>
        </button>
        {/* _top: the demo may be running in a frame on the landing page. A plain link also
            makes sure the demo's in-memory records are gone before any real page opens. */}
        <a
          href="/#contact"
          target="_top"
          className="inline-flex h-[38px] shrink-0 items-center rounded-xl bg-white px-3.5 text-[13px] font-semibold text-[#0b3860] transition duration-150 hover:bg-[#e1ebf4] active:scale-95 motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#479de9]"
        >
          <span className="sm:hidden">Get this</span>
          <span className="hidden sm:inline">Get this for my building</span>
        </a>
      </div>

      {open && (
        <div
          ref={listRef}
          id="demo-tasks"
          role="region"
          aria-label="Things to try"
          className="absolute right-2 top-full mt-2 w-[min(380px,calc(100vw-16px))] rounded-2xl border border-zinc-200 bg-white p-2 text-zinc-900 shadow-[var(--shadow-modal)] animate-fade-down"
        >
          <div className="flex items-center justify-between pl-3">
            <h2 className="text-[16px] font-semibold font-['Sora']">Things to try</h2>
            <button
              type="button"
              onClick={() => { setOpen(false); toggleRef.current?.focus(); }}
              aria-label="Close the list"
              className="grid h-[42px] w-[42px] place-items-center rounded-full text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8]"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <ul className="pb-2">
            {TASKS.map((task) => {
              const isDone = done.includes(task.id);
              return (
                <li key={task.id} className="flex gap-3 px-3 py-2.5">
                  <span
                    className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border ${
                      isDone ? "border-[#0b3860] bg-[#0b3860] text-white" : "border-zinc-300"
                    }`}
                  >
                    {isDone && <Check size={13} strokeWidth={3} aria-hidden="true" />}
                  </span>
                  <div>
                    <div className="text-[14px] font-semibold">
                      {task.title}
                      {isDone && <span className="sr-only"> (done)</span>}
                    </div>
                    <p className="mt-0.5 text-[13px] leading-relaxed text-zinc-600">{task.hint}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
