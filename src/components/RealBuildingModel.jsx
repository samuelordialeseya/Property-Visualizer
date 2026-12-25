"use client";
// Real Building Model ("shell"): a scanned or architect-made GLB of the actual
// building, shown around the operational unit boxes. The unit boxes stay the
// source of truth for status / tenants / tickets; this layer is purely visual.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { Upload, Trash2, Check, X, Maximize2, AlertTriangle } from "lucide-react";
import { deleteStoredFile, uploadModelFile } from "@/hooks/useFirestore";

export const SHELL_WARN_BYTES = 15 * 1024 * 1024;
export const SHELL_MAX_BYTES = 60 * 1024 * 1024;
export const SHELL_WARN_TRIANGLES = 300_000;

export const DEFAULT_SHELL_TRANSFORM = {
  scale: 1,
  rotation_y: 0, // degrees
  offset_x: 0,
  offset_y: 0,
  offset_z: 0,
};

/**
 * Renders the GLB. The model is auto-normalized (centered on X/Z, base sitting
 * on y = 0) before the owner's alignment transform is applied, so most scans
 * land roughly in place without touching the sliders.
 *
 * - opacity < 1 → "See-through" mode (units visible inside)
 * - clipHeight  → cuts everything above that height (floor isolation)
 * - Raycasting is disabled so clicks pass through to the unit hitboxes.
 */
export function RealBuildingShell({ url, transform, opacity = 1, clipHeight = null, onStats }) {
  const { scene } = useGLTF(url, true, true);
  const { invalidate } = useThree();

  // Clone once per load so material tweaks never leak into drei's loader cache.
  const { model, stats } = useMemo(() => {
    const root = scene.clone(true);
    let triangles = 0;
    root.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.raycast = () => null;
      obj.castShadow = false;
      obj.receiveShadow = false;
      const geo = obj.geometry;
      triangles += geo.index ? geo.index.count / 3 : (geo.attributes.position?.count || 0) / 3;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const cloned = mats.map((m) => {
        const c = m.clone();
        c.userData.baseOpacity = m.opacity ?? 1;
        c.userData.baseTransparent = !!m.transparent;
        return c;
      });
      obj.material = Array.isArray(obj.material) ? cloned : cloned[0];
    });

    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    // Normalize: center X/Z on origin, put the lowest point on the ground.
    root.position.set(-center.x, -box.min.y, -center.z);

    return {
      model: root,
      stats: {
        triangles: Math.round(triangles),
        width: size.x,
        height: size.y,
        depth: size.z,
      },
    };
  }, [scene]);

  useEffect(() => {
    onStats?.(stats);
  }, [stats, onStats]);

  // Apply opacity and floor clipping, then request a frame (frameloop="demand").
  // (Canvas sets gl.localClippingEnabled; no planes = no clipping shader cost.)
  useEffect(() => {
    const seeThrough = opacity < 0.999;
    // Keep everything below clipHeight; plane normal points down.
    const planes =
      clipHeight == null ? null : [new THREE.Plane(new THREE.Vector3(0, -1, 0), clipHeight)];
    model.traverse((obj) => {
      if (!obj.isMesh) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => {
        m.transparent = seeThrough || m.userData.baseTransparent;
        m.opacity = m.userData.baseOpacity * opacity;
        m.depthWrite = !seeThrough;
        m.clippingPlanes = planes;
        m.needsUpdate = true;
      });
    });
    invalidate();
  }, [model, opacity, clipHeight, invalidate]);

  // Dispose cloned materials when the model is swapped or removed.
  useEffect(() => {
    return () => {
      model.traverse((obj) => {
        if (!obj.isMesh) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m.dispose());
      });
    };
  }, [model]);

  const t = { ...DEFAULT_SHELL_TRANSFORM, ...(transform || {}) };
  return (
    <group
      position={[t.offset_x, t.offset_y, t.offset_z]}
      rotation={[0, THREE.MathUtils.degToRad(t.rotation_y), 0]}
      scale={t.scale}
    >
      <primitive object={model} />
    </group>
  );
}

/**
 * Keeps a broken/unreachable model from taking down the whole Canvas: the
 * scene falls back to the normal unit view and the parent is told why.
 */
export class ShellErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error) {
    console.error("Real building model failed to load:", error);
    this.props.onError?.(error);
  }
  componentDidUpdate(prevProps) {
    if (prevProps.url !== this.props.url && this.state.failed) {
      this.setState({ failed: false });
    }
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function formatMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function SliderRow({ label, value, min, max, step, unit = "", onChange }) {
  return (
    <label className="block">
      <div className="flex items-center justify-between text-[11px] font-['Manrope'] mb-1">
        <span className="text-[#8b949e] font-bold">{label}</span>
        <span className="text-[#f0f6fc] font-['Sora'] tabular-nums">
          {Number(value).toFixed(step < 0.1 ? 2 : 1)}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full accent-[#479de9] cursor-pointer"
      />
    </label>
  );
}

/**
 * Side panel (no backdrop, so the 3D scene stays visible while aligning).
 * `draft` is the working shell object; the parent renders it live.
 */
export function RealBuildingPanel({
  building,
  draft,
  setDraft,
  stats,
  loadError = false,
  unitBounds, // { width, depth } of the unit boxes, for "Fit to rooms"
  onSave,
  onRemove,
  onClose,
  isSaving,
}) {
  const fileInputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");

  const t = { ...DEFAULT_SHELL_TRANSFORM, ...(draft || {}) };
  const setT = (patch) => setDraft((prev) => ({ ...DEFAULT_SHELL_TRANSFORM, ...(prev || {}), ...patch }));

  const handleFile = async (file) => {
    if (!file) return;
    setError("");
    if (!/\.glb$/i.test(file.name)) {
      setError("Please choose a .glb file. Most scanning apps (Polycam, Luma, RealityScan) can export GLB.");
      return;
    }
    if (file.size > SHELL_MAX_BYTES) {
      setError(`This file is ${formatMB(file.size)}. The limit is ${formatMB(SHELL_MAX_BYTES)}. Export a lower-detail version from your scanning app.`);
      return;
    }
    setProgress(0);
    setUploading(true);
    try {
      const safeName = file.name.replace(/[^a-z0-9._-]/gi, "_");
      const path = `buildings/${building.id}/models/${Date.now()}-${safeName}`;
      const url = await uploadModelFile(path, file, { buildingId: building.id, onProgress: setProgress });
      // An earlier upload that was never saved would only take up space
      if (draft?.url && draft.url !== building.shell_model?.url) {
        deleteStoredFile(draft.url).catch((err) => console.warn("Unused model was not removed:", err));
      }
      setDraft({
        ...DEFAULT_SHELL_TRANSFORM,
        url,
        file_name: file.name,
        size_bytes: file.size,
      });
    } catch (err) {
      console.error("Model upload failed:", err);
      setError(err?.message || "Upload failed. Check your connection and try again.");
    } finally {
      setUploading(false);
    }
  };

  const fitToRooms = () => {
    if (!stats || !unitBounds || !stats.width || !stats.depth) return;
    // Match the model's footprint to the unit boxes' footprint (larger side to larger side).
    const modelMax = Math.max(stats.width, stats.depth);
    const roomsMax = Math.max(unitBounds.width, unitBounds.depth);
    if (modelMax <= 0 || roomsMax <= 0) return;
    setT({ scale: Number((roomsMax / modelMax).toFixed(3)), offset_x: unitBounds.centerX || 0, offset_z: unitBounds.centerZ || 0, offset_y: 0 });
  };

  const sizeWarning = draft?.size_bytes > SHELL_WARN_BYTES;
  const triWarning = stats?.triangles > SHELL_WARN_TRIANGLES;

  return (
    <div className="pointer-events-auto absolute right-3 top-20 bottom-24 z-40 w-[320px] max-w-[calc(100vw-1.5rem)] overflow-y-auto hud-surface rounded-3xl p-4 text-[#f0f6fc] animate-scale-in">
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#262f38]">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#479de9] font-['Manrope']">
            Real building
          </div>
          <h3 className="text-[15px] font-bold font-['Sora'] tracking-[-0.02em] mt-0.5">
            3D model of your property
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="press-scale h-8 w-8 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-[#262f38] flex items-center justify-center text-[#8b949e] hover:text-white cursor-pointer"
        >
          <X size={14} />
        </button>
      </div>

      <p className="text-[11.5px] text-[#8b949e] font-['Manrope'] leading-relaxed mt-3">
        Scan your building with a phone app such as Polycam, Luma or RealityScan, or ask your architect for a 3D file,
        and export it as <strong className="text-[#f0f6fc]">.glb</strong>. Your units stay inside it, color-coded and clickable.
      </p>

      <input
        ref={fileInputRef}
        type="file"
        accept=".glb,model/gltf-binary"
        className="hidden"
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        disabled={uploading}
        onClick={() => fileInputRef.current?.click()}
        className="press-scale mt-3 w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#2270b8] hover:bg-[#3186d6] disabled:opacity-60 text-white text-[12px] font-bold font-['Manrope'] cursor-pointer"
      >
        <Upload size={13} />
        {uploading ? `Uploading… ${Math.round(progress * 100)}%` : draft?.url ? "Replace model" : "Upload model (.glb)"}
      </button>

      {error && (
        <div role="alert" className="mt-2 rounded-xl border border-red-500/40 bg-red-500/10 p-2.5 text-[11px] text-red-300 font-['Manrope']">
          {error}
        </div>
      )}

      {draft?.url && (
        <>
          <div className="mt-3 rounded-xl bg-[#0b0f13] border border-[#262f38] p-2.5 text-[11px] font-['Manrope'] text-[#8b949e] space-y-0.5">
            <div className="text-[#f0f6fc] font-bold truncate">{draft.file_name || "Building model"}</div>
            <div className="tabular-nums">
              {draft.size_bytes ? formatMB(draft.size_bytes) : "—"}
              {loadError ? "" : stats ? ` · ${stats.triangles.toLocaleString()} triangles` : " · loading…"}
            </div>
          </div>

          {loadError && (
            <div role="alert" className="mt-2 rounded-xl border border-red-500/40 bg-red-500/10 p-2.5 text-[11px] text-red-300 font-['Manrope']">
              This model couldn&apos;t be opened. Try exporting it again as .glb, or upload a different file.
            </div>
          )}

          {(sizeWarning || triWarning) && (
            <div className="mt-2 flex gap-2 rounded-xl border border-amber-400/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-200 font-['Manrope']">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span>This model is heavy and may feel slow on iPad. If it does, export a lower-detail version from your scanning app.</span>
            </div>
          )}

          <div className="mt-4 flex items-center justify-between">
            <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#8b949e] font-['Manrope']">
              Line it up with your units
            </div>
            <button
              type="button"
              onClick={fitToRooms}
              disabled={!stats}
              title="Resize and center the model to match your unit boxes"
              className="press-scale flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-[#262f38] text-[11px] font-bold font-['Manrope'] disabled:opacity-40 cursor-pointer"
            >
              <Maximize2 size={11} /> Fit to units
            </button>
          </div>

          <div className="mt-3 space-y-3">
            <SliderRow label="Size" value={t.scale} min={0.05} max={5} step={0.01} unit="×" onChange={(v) => setT({ scale: v })} />
            <SliderRow label="Turn" value={t.rotation_y} min={-180} max={180} step={1} unit="°" onChange={(v) => setT({ rotation_y: v })} />
            <SliderRow label="Move left / right" value={t.offset_x} min={-30} max={30} step={0.05} unit=" m" onChange={(v) => setT({ offset_x: v })} />
            <SliderRow label="Move front / back" value={t.offset_z} min={-30} max={30} step={0.05} unit=" m" onChange={(v) => setT({ offset_z: v })} />
            <SliderRow label="Move up / down" value={t.offset_y} min={-5} max={5} step={0.05} unit=" m" onChange={(v) => setT({ offset_y: v })} />
          </div>
        </>
      )}

      <div className="mt-5 flex gap-2">
        {draft?.url && (
          <button
            type="button"
            onClick={onRemove}
            disabled={isSaving}
            className="press-scale flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-red-500/15 border border-[#262f38] text-[11.5px] font-bold text-[#8b949e] hover:text-red-300 font-['Manrope'] cursor-pointer"
          >
            <Trash2 size={12} /> Remove
          </button>
        )}
        <button
          type="button"
          onClick={onSave}
          disabled={isSaving || uploading}
          className="press-scale flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-[#2270b8] hover:bg-[#3186d6] disabled:opacity-60 text-white text-[12px] font-bold font-['Manrope'] cursor-pointer"
        >
          <Check size={13} /> {isSaving ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}
