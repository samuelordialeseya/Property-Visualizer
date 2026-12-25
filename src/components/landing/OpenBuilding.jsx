"use client";
import { useRef, useState } from "react";
import { MoveHorizontal } from "lucide-react";

const DOT = { paid: "#d98a53", late: "#e05c5c", soon: "#d98a53" };
const clamp = (n) => Math.min(100, Math.max(0, n));

/**
 * Two pictures of the same sample building, taken in the app from the same spot. Dragging
 * across them opens the walls and shows who lives where. No 3D runs on this page.
 */
export default function OpenBuilding({ tags }) {
  const [cut, setCut] = useState(63); // how much of the width is opened up, in percent
  const [touched, setTouched] = useState(false);
  const sceneRef = useRef(null);
  const holding = useRef(false);

  const moveTo = (value) => {
    setTouched(true);
    setCut(clamp(value));
  };
  const follow = (e) => {
    const box = sceneRef.current.getBoundingClientRect();
    moveTo(((e.clientX - box.left) / box.width) * 100);
  };

  return (
    <div
      ref={sceneRef}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        holding.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        follow(e);
      }}
      onPointerMove={(e) => { if (holding.current) follow(e); }}
      onPointerUp={() => { holding.current = false; }}
      onPointerCancel={() => { holding.current = false; }}
      // pan-y: a finger moving up or down still scrolls the page
      className={`relative cursor-ew-resize select-none [touch-action:pan-y] ${touched ? "" : "open-building-intro"}`}
    >
      <img
        src="/landing/hero-outside.webp"
        srcSet="/landing/hero-outside-900.webp 900w, /landing/hero-outside.webp 1700w"
        sizes="(min-width: 1024px) 1250px, 165vw"
        width={1700}
        height={1290}
        alt="3D model of a four-storey sample apartment building with balconies, a gate and parking"
        fetchPriority="high"
        draggable={false}
        className="block h-auto w-full"
      />
      <img
        src="/landing/hero-inside.webp"
        srcSet="/landing/hero-inside-900.webp 900w, /landing/hero-inside.webp 1700w"
        sizes="(min-width: 1024px) 1250px, 165vw"
        width={1700}
        height={1290}
        alt="The same building opened up floor by floor. The room of a tenant who is late with rent is red."
        draggable={false}
        style={{ clipPath: `inset(0 ${100 - cut}% 0 0)`, WebkitClipPath: `inset(0 ${100 - cut}% 0 0)` }}
        className="open-building-inside absolute inset-0 block h-auto w-full"
      />

      {tags.map((tag) => (
        <div
          key={tag.unit}
          style={{ left: `${tag.x}%`, top: `${tag.y}%` }}
          className={`open-building-tag pointer-events-none absolute z-10 transition-opacity duration-200 ${tag.wideOnly ? "hidden sm:block" : ""} ${cut > tag.x + 1 ? "opacity-100" : "opacity-0"}`}
        >
          {/* The pointed corner sits on the room */}
          <div className={`absolute bottom-0 whitespace-nowrap rounded-xl border border-[#3a4653] bg-[#141a21] px-3 py-2 text-white shadow-[0_8px_24px_-6px_rgba(0,0,0,0.7)] ${tag.toLeft ? "right-0 rounded-br-none" : "left-0 rounded-bl-none"}`}>
            <div className="flex items-center gap-1.5 text-[12px] font-semibold leading-tight">
              <span className="h-2 w-2 rounded-full" style={{ background: DOT[tag.tone] }} />
              {tag.unit}
            </div>
            <div className="mt-0.5 text-[12px] leading-tight text-[#c3cdd6]">{tag.note}</div>
          </div>
        </div>
      ))}

      <div
        style={{ left: `${cut}%` }}
        className="open-building-line pointer-events-none absolute bottom-[6%] top-[9%] w-0.5 -translate-x-1/2 bg-white/80"
      >
        <label className="pointer-events-auto absolute left-1/2 top-[84%] block h-12 w-12 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize">
          <span className="sr-only">Open the building up</span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(cut)}
            onChange={(e) => moveTo(Number(e.target.value))}
            aria-valuetext={`${Math.round(cut)}% opened`}
            className="peer absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
          />
          <span className="pointer-events-none grid h-12 w-12 place-items-center rounded-full bg-white text-[#0b3860] shadow-[0_6px_20px_-4px_rgba(0,0,0,0.6)] peer-focus-visible:ring-4 peer-focus-visible:ring-[#479de9]">
            <MoveHorizontal size={22} aria-hidden="true" />
          </span>
          {!touched && (
            <span aria-hidden="true" className="open-building-tag pointer-events-none absolute right-full top-1/2 mr-2 -translate-y-1/2 sm:left-full sm:right-auto sm:ml-2 sm:mr-0 whitespace-nowrap rounded-lg bg-[#0b0f13] px-2.5 py-1.5 text-[13px] font-semibold text-white">
              Drag to look inside
            </span>
          )}
        </label>
      </div>
    </div>
  );
}
