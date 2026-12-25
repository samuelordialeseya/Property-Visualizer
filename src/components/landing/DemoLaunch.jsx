"use client";
import { useRef, useState } from "react";
import { Maximize2, Play, X } from "lucide-react";

const lightButton =
  "inline-flex min-h-[46px] items-center gap-2 rounded-xl px-4 text-[14px] font-semibold text-white transition duration-150 hover:bg-white/10 active:scale-95 motion-reduce:active:scale-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white";

/**
 * A picture of the demo that turns into the real thing when asked. Nothing of the demo,
 * least of all the 3D, is downloaded before that. Phones open it full screen instead.
 */
export default function DemoLaunch() {
  const [running, setRunning] = useState(false);
  const [ready, setReady] = useState(false);
  const launchRef = useRef(null);

  const start = (e) => {
    const newTab = e.metaKey || e.ctrlKey || e.shiftKey;
    if (newTab || !window.matchMedia("(min-width: 768px)").matches) return;
    e.preventDefault();
    setRunning(true);
  };

  const stop = () => {
    setRunning(false);
    setReady(false);
    // The close button is gone, so the keyboard continues where the visitor started
    requestAnimationFrame(() => launchRef.current?.focus());
  };

  return (
    <div>
      <div className="relative overflow-hidden rounded-2xl border border-white/15 bg-[#0b0f13] md:h-[min(780px,86vh)] md:min-h-[560px]">
        {!ready && (
          <img
            src="/landing/demo-poster.webp"
            width={1440}
            height={900}
            alt="The demo's dashboard: three sample buildings, rent collected this month and tenants who are late"
            loading="lazy"
            className="block h-auto w-full md:h-full md:object-cover md:object-top"
          />
        )}
        {running ? (
          <>
            {!ready && (
              <p role="status" className="absolute inset-0 grid place-items-center bg-[#051b30]/80 text-[16px] font-semibold text-white">
                Opening the demo…
              </p>
            )}
            <iframe
              src="/demo"
              title="Property Visualizer live demo"
              onLoad={() => setReady(true)}
              className={`absolute inset-0 h-full w-full border-0 bg-zinc-100 ${ready ? "" : "opacity-0"}`}
            />
          </>
        ) : (
          <a
            ref={launchRef}
            href="/demo"
            onClick={start}
            className="group absolute inset-0 grid place-items-center bg-[#051b30]/45 transition-colors duration-200 hover:bg-[#051b30]/30 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-[#479de9]"
          >
            <span className="inline-flex min-h-[54px] items-center gap-3 rounded-xl bg-white px-6 text-[16px] font-semibold text-[#0b3860] shadow-[var(--shadow-modal)] transition-transform duration-150 group-active:scale-95 motion-reduce:group-active:scale-100">
              <Play size={18} fill="currentColor" aria-hidden="true" />
              Start the demo
            </span>
          </a>
        )}
      </div>
      <div className="mt-3 flex min-h-[46px] flex-wrap items-center justify-between gap-x-4">
        <p className="text-[14px] text-[#c3d7e9]">No login needed. Changes disappear when you close it.</p>
        <div className="hidden items-center md:flex">
          {running && (
            <button type="button" onClick={stop} className={lightButton}>
              <X size={16} aria-hidden="true" /> Close demo
            </button>
          )}
          <a href="/demo" className={lightButton}>
            <Maximize2 size={15} aria-hidden="true" /> Open full screen
          </a>
        </div>
      </div>
    </div>
  );
}
