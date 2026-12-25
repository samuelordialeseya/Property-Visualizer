"use client";
import React, { useRef, useMemo, useState, useEffect, useCallback, Component, Suspense } from "react";
import { Canvas, useThree, useFrame } from "@react-three/fiber";
import { OrbitControls, Edges, Html, Bvh } from "@react-three/drei";
import * as THREE from "three";
import {
  Building2, ArrowLeft, Pencil, Layers, X, Check, Plus, CopyPlus,
  RotateCw, Trash2, Info, Box, Grid, Square, Search, Upload, Wrench,
  HelpCircle, MousePointer, Move, Maximize2, Palette, ChevronUp,
  ChevronDown, ChevronLeft, ChevronRight, Sparkles, Copy, Eye, Camera, MapPin, Tag,
  Undo2, Redo2, Loader2
} from "lucide-react";
import {
  moveRoom,
  placeRoomAt,
  resizeRoom,
  rotateRoom90,
  findFreeSpot,
  nextUnitLabel,
  duplicateRoom,
  copyFloor,
  toEditorRoom,
  layoutChanges,
  unitRecords,
  describeEdit,
  dragTarget,
  MIN_SIZE,
  MAX_SIZE,
} from "@/lib/roomEdit";
import { UNIT_H } from "@/lib/footprints";
import { useMaintenanceTickets, deleteStoredFile } from "@/hooks/useFirestore";
import { isRentable, unitStanding } from "@/lib/finance";
import {
  solveFloorTopology,
  normalizeSpace,
  fitRoofsToRooms,
  repairStoredRoofs,
} from "@/lib/buildingGeometry";
import {
  ARCHITECTURAL_PRESETS,
  parseAgentBlueprintJSON,
  serializeBlueprintJSON,
} from "@/lib/architecturalPresets";
import {
  PhotoFacadeShell,
  DetailedUnitInterior3D,
  SiteContext3D,
  SiteAndFacadeModal,
  BatchedFloorArchitecture3D,
  BuildingRoofs3D,
} from "./ArchitecturalSceneElements";
import Blueprint2DView from "./Blueprint2DView";
import Dialog from "./ui/Dialog";
import { confirmDialog } from "./ui/ConfirmDialog";
import { toast, dismissToast } from "./ui/Toast";
import { useStoredFileUrl } from "./ui/StoredImage";
import { BUTTON } from "./ui/buttonStyles";
import { RealBuildingShell, RealBuildingPanel, ShellErrorBoundary } from "./RealBuildingModel";

function checkWebGLSupport() {
  if (typeof window === "undefined") return true;
  try {
    if (!window.WebGLRenderingContext && !window.WebGL2RenderingContext) return false;
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
    const isSupported = !!gl;
    if (gl) {
      const ext = gl.getExtension("WEBGL_lose_context");
      if (ext) ext.loseContext();
    }
    return isSupported;
  } catch (e) {
    return true;
  }
}

// ─── Hardware performance profiling for mobile devices / iPad Air 2 standard ─
function checkDevicePerformance() {
  if (typeof window === "undefined") {
    return { isLowPower: false, dpr: 1.25, antialias: true, precision: "highp" };
  }
  const isTouch = "ontouchstart" in window || (navigator.maxTouchPoints && navigator.maxTouchPoints > 0);
  const isApple = /iPad|iPhone|iPod|Macintosh/i.test(navigator.userAgent);
  const cores = navigator.hardwareConcurrency || 4;
  const memory = navigator.deviceMemory || 4;

  const isLowPower = isTouch && (cores <= 4 || memory <= 3 || (isApple && cores <= 6));

  return {
    isLowPower,
    dpr: isLowPower ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.35),
    antialias: !isLowPower,
    precision: isLowPower ? "mediump" : "highp",
  };
}

// ─── Colours ────────────────────────────────────────────────────────────────
const STATUS_COLOR = {
  occupied: 0xd98a53,
  overdue:  0xe05c5c,
  vacant:   0x6e8592,
};
const UNIT_BODY_COLOR  = 0x5b6c7d;
const ROOF_COLOR       = 0x3d4e5e;
const WINDOW_COLOR     = 0xf9d392;
const DOOR_COLOR       = 0x479de9;
const GROUND_COLOR     = 0x121720;
const SLAB_COLOR       = 0x1a222c;

// What a building looks like before its first Save Layout
const DEFAULT_ARCHITECTURE = {
  floor_height: 2.6,
  wall_material: "stucco",
  exterior_color: "#e5dacb",
  railing_style: "steel_grill",
  roof_type: "gable",
};

const SAVE_PATIENCE_MS = 8000;

// "Unit 101, Unit 102 and 3 more"
const nameRooms = (labels, max = 3) => {
  if (labels.length <= 1) return labels[0] || "";
  if (labels.length <= max) return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
  return `${labels.slice(0, max - 1).join(", ")} and ${labels.length - max + 1} more`;
};

const STATUS_CSS = { occupied: '#d98a53', overdue: '#e05c5c', vacant: '#6e8592' };

// ─── Camera Controller for smooth auto-framing ───────────────────────────────
function CameraController({ selectedUnit, isEditMode, cameraPreset }) {
  const { camera, size, controls, invalidate } = useThree();
  const targetPos = useMemo(() => new THREE.Vector3(0, 1.4, 0), []);

  useEffect(() => {
    if (!camera || !controls) return;
    if (cameraPreset === "top-down") {
      camera.position.set(0, 16, 0.05);
      controls.target.set(0, 0, 0);
    } else if (cameraPreset === "front") {
      camera.position.set(0, 4.0, 14);
      controls.target.set(0, 1.8, 0);
    } else if (cameraPreset === "isometric") {
      camera.position.set(11, 9.0, 13);
      controls.target.set(0, 1.6, 0);
    }
    controls.update();
    invalidate();
  }, [cameraPreset, camera, controls, invalidate]);

  useEffect(() => {
    if (selectedUnit && !isEditMode) invalidate();
  }, [selectedUnit, isEditMode, invalidate]);

  useFrame((state, delta) => {
    if (!camera || !controls || !size || size.width <= 0 || size.height <= 0) return;
    const safeDelta = Math.min(delta, 0.1);

    if (selectedUnit && !isEditMode) {
      const isDesktop = size.width >= 768;
      const floorOffset = ((selectedUnit.floor || 1) - 1) * (UNIT_H + 0.11);
      const h = selectedUnit.height || 2.2;
      const y = floorOffset + h / 2;
      const panOffset = isDesktop ? -1.0 : 0;
      targetPos.set((selectedUnit.x || 0) + panOffset, y, selectedUnit.z || 0);
      if (controls.target.distanceToSquared(targetPos) > 0.0001) {
        controls.target.lerp(targetPos, 4 * safeDelta);
        controls.update();
        invalidate();
      }
    }
  });

  return null;
}

function computeBuildingBounds(units, floorHeight = 2.6) {
  if (!units || units.length === 0) {
    return {
      minX: -6,
      maxX: 6,
      minZ: -4,
      maxZ: 4,
      width: 12,
      depth: 8,
      centerX: 0,
      centerZ: 0,
      totalHeight: floorHeight + 0.2,
    };
  }
  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity,
    maxFloor = 1;
  units.forEach((rawU) => {
    const u = normalizeSpace(rawU);
    const bPad = u.has_balcony ? u.balcony_depth || 1.0 : 0;
    minX = Math.min(minX, u.x1 - bPad);
    maxX = Math.max(maxX, u.x2 + bPad);
    minZ = Math.min(minZ, u.z1 - bPad);
    maxZ = Math.max(maxZ, u.z2 + bPad);
    maxFloor = Math.max(maxFloor, u.floor || 1);
  });
  const width = Math.max(4, maxX - minX);
  const depth = Math.max(4, maxZ - minZ);
  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const totalHeight = maxFloor * floorHeight + 0.2;
  return { minX, maxX, minZ, maxZ, width, depth, centerX, centerZ, totalHeight };
}

/**
 * Lightweight interactive hitbox & interior status renderer per rentable unit.
 * All heavy walls, windows, doors, slabs, railings, and staircases are rendered
 * by BatchedFloorArchitecture3D with raycast disabled for 60 FPS mobile speed.
 */
function UnitHitboxVolume3D({
  unit,
  floorHeight = 2.6,
  isSelected,
  onClick,
  activeFloor,
  searchQuery,
  statusFilter = "all",
  pinMode = "auto",
  hoveredUnitId,
  onHover,
  isEditMode,
  onDragStart,
  hasActiveTicket,
  isOrbiting,
  isLowPower,
  isCutaway,
  volumeHidden = false, // "Real building" view: box is invisible but still clickable
}) {
  const norm = useMemo(() => normalizeSpace(unit), [unit]);
  const unitFloor = norm.floor || 1;
  const baseY = (unitFloor - 1) * floorHeight;
  const bw = Math.max(0.6, norm.width - 0.16);
  const bd = Math.max(0.6, norm.depth - 0.16);
  const bh = floorHeight - 0.18;

  const statusHex = STATUS_COLOR[norm.status] || STATUS_COLOR.vacant;
  const statusCss = STATUS_CSS[norm.status] || STATUS_CSS.vacant;
  const isGhosted = activeFloor !== "All" && unitFloor !== Number(activeFloor);

  const q = searchQuery.trim().toLowerCase();
  const matchesSearch =
    q.length === 0 ||
    (norm.unit_label || "").toLowerCase().includes(q) ||
    (norm.tenant?.name || "").toLowerCase().includes(q);

  const unitStatus = norm.status || "vacant";
  const matchesStatusFilter =
    statusFilter === "all" ||
    (statusFilter === "maintenance"
      ? hasActiveTicket
      : unitStatus === statusFilter);

  const isDimmed = !isEditMode && (!matchesSearch || !matchesStatusFilter);
  const isFilterHighlighted =
    !isEditMode &&
    ((q.length > 0 && matchesSearch) ||
      (statusFilter !== "all" && matchesStatusFilter));

  const isHovered = hoveredUnitId === norm.id;
  const isCommonArea = norm.element_type === "common_area";

  // Pin Z offset: front units face South (+Z), rear units face North (-Z)
  const pinZ = isCutaway
    ? 0
    : norm.z < -0.1
      ? -norm.depth / 2 - 0.16
      : norm.depth / 2 + 0.16;

  // Adaptive pin visibility:
  // - "off": never show passive pins (hover card still works)
  // - "all": show all un-ghosted & un-dimmed units
  // - "auto" (default): show only if selected, filter/search match, floor isolated, or in edit mode
  const shouldShowPin = useMemo(() => {
    if (isGhosted || isHovered || (isOrbiting && isLowPower)) return false;
    if (pinMode === "off") return false;
    if (pinMode === "all") return !isDimmed;
    if (isSelected || isFilterHighlighted) return true;
    if (activeFloor !== "All" && !isDimmed) return true;
    if (isEditMode && !isDimmed) return true;
    return false;
  }, [
    isGhosted,
    isHovered,
    isOrbiting,
    isLowPower,
    pinMode,
    isDimmed,
    isSelected,
    isFilterHighlighted,
    activeFloor,
    isEditMode,
  ]);

  const handleSelect = (e) => {
    e.stopPropagation();
    if (onClick) onClick(unit);
  };

  const handlePointerDown = (e) => {
    if (!isEditMode || !onDragStart || e.pointerType !== "mouse" || e.button !== 0) return;
    e.stopPropagation();
    onDragStart(norm, e.point, e.nativeEvent);
  };

  const handlePointerOver = (e) => {
    if (e.pointerType === "mouse") {
      e.stopPropagation();
      if (onHover) onHover(norm.id);
    }
  };

  const handlePointerOut = (e) => {
    if (e.pointerType === "mouse") {
      e.stopPropagation();
      if (onHover) onHover(null);
    }
  };

  return (
    <group position={[norm.x, baseY, norm.z]}>
      {/* 1. Single BVH-Indexed Interactive Hitbox & Floor Status Plate */}
      <mesh
        position={[0, isCutaway ? 0.06 : bh / 2, 0]}
        onClick={handleSelect}
        onPointerDown={handlePointerDown}
        onPointerOver={handlePointerOver}
        onPointerOut={handlePointerOut}
      >
        <boxGeometry args={[bw, isCutaway ? 0.12 : bh, bd]} />
        <meshStandardMaterial
          color={isCommonArea ? "#475569" : statusHex}
          roughness={0.5}
          emissive={
            isSelected
              ? "#38bdf8"
              : isHovered || isFilterHighlighted
                ? statusCss
                : "#000000"
          }
          emissiveIntensity={
            isSelected
              ? 0.45
              : isHovered
                ? 0.28
                : isFilterHighlighted
                  ? 0.32
                  : 0
          }
          transparent
          // In "Real building" view the box is hidden inside the scanned model; the
          // active unit glows through the walls (depthTest off) so it's still findable.
          colorWrite={!volumeHidden || isSelected || isHovered || isFilterHighlighted}
          depthTest={!(volumeHidden && (isSelected || isHovered || isFilterHighlighted))}
          opacity={
            volumeHidden
              ? isSelected || isHovered || isFilterHighlighted
                ? 0.4
                : 0
              : isGhosted
              ? 0.05
              : isDimmed
                ? 0.08
                : isCutaway
                  ? isCommonArea
                    ? 0.95
                    : isSelected
                      ? 0.35
                      : isHovered
                        ? 0.22
                        : isFilterHighlighted
                          ? 0.26
                          : 0
                  : isSelected || isHovered || isFilterHighlighted
                    ? 0.44
                    : 0.16
          }
          depthWrite={false}
          polygonOffset={isCutaway}
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
        {(isSelected || isHovered || isFilterHighlighted) && !volumeHidden && (
          <Edges
            scale={1.005}
            threshold={20}
            color={isSelected ? "#38bdf8" : isFilterHighlighted ? statusCss : "#ffffff"}
          />
        )}
      </mesh>

      {/* 2. Exterior Mode Base Status Glow Strip (Visible along unit perimeter) */}
      {!isCutaway && !isGhosted && !isCommonArea && !volumeHidden && (
        <mesh position={[0, 0.08, 0]} raycast={() => null}>
          <boxGeometry args={[norm.width + 0.05, 0.14, norm.depth + 0.05]} />
          <meshStandardMaterial
            color={statusHex}
            emissive={statusHex}
            emissiveIntensity={isSelected || isHovered || isFilterHighlighted ? 0.55 : 0.22}
            roughness={0.4}
            transparent={isDimmed}
            opacity={isDimmed ? 0.12 : 0.95}
          />
        </mesh>
      )}

      {/* 3. Cutaway Dollhouse Interior Furnishings (Bed, Mattress, Desk, Wardrobe, Ceramic Tile) */}
      {isCutaway && !isGhosted && !isDimmed && !isCommonArea && (
        <group position={[0, bh / 2, 0]}>
          <DetailedUnitInterior3D
            w={bw}
            d={bd}
            h={bh}
            statusColor={statusCss}
            isOccupied={norm.status === "occupied"}
          />
        </group>
      )}

      {/* 4. Floating Unit Status Pin */}
      {shouldShowPin && (
        <Html
          position={[
            0,
            isCutaway ? 0.95 : floorHeight * 0.62,
            pinZ,
          ]}
          center
          zIndexRange={[10, 0]}
          style={{ pointerEvents: "none" }}
          occlude
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "5px",
              background: isSelected ? "#0b3860" : "#141a21",
              border: isSelected
                ? "1.5px solid #479de9"
                : isFilterHighlighted
                  ? `1.5px solid ${statusCss}`
                  : "1px solid #262f38",
              borderRadius: "999px",
              padding: "2px 8px 2px 6px",
              fontSize: "11px",
              fontWeight: 700,
              fontFamily: "Manrope, sans-serif",
              fontVariantNumeric: "tabular-nums",
              color: "#f4f4f5",
              whiteSpace: "nowrap",
              boxShadow: "0 4px 12px rgba(0,0,0,0.45)",
              willChange: "transform",
            }}
          >
            <span
              style={{
                height: 6,
                width: 6,
                borderRadius: "50%",
                background: isCommonArea ? "#94a3b8" : statusCss,
                flexShrink: 0,
                display: "inline-block",
              }}
            />
            {norm.unit_label || "?"}
          </div>
        </Html>
      )}

      {/* 5. Rich Desktop Hover Card */}
      {isHovered && !isGhosted && !isEditMode && (
        <Html
          center
          position={[0, floorHeight + 0.45, 0]}
          zIndexRange={[20, 11]}
          style={{ pointerEvents: "none" }}
          occlude={false}
        >
          <div
            style={{
              width: 204,
              background: "#141a21",
              border: "1px solid #262f38",
              borderRadius: 16,
              padding: "11px 13px",
              boxShadow: "0 16px 36px rgba(0,0,0,0.55)",
              fontFamily: "Manrope, sans-serif",
              fontVariantNumeric: "tabular-nums",
              color: "#f4f4f5",
              willChange: "transform",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 4,
              }}
            >
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  color: "#94a3b8",
                  textTransform: "uppercase",
                  letterSpacing: "0.08em",
                }}
              >
                {norm.unit_label}
              </span>
              <span style={{ fontSize: 10, color: "#64748b", fontWeight: 600 }}>
                Floor {unitFloor}
              </span>
            </div>
            <div
              style={{
                fontSize: 14,
                fontWeight: 700,
                fontFamily: "Sora, sans-serif",
                color: "#ffffff",
                marginBottom: 7,
                lineHeight: 1.25,
              }}
            >
              {isCommonArea
                ? "Shared Space"
                : norm.tenant?.name || "Vacant Unit"}
            </div>
            {!isCommonArea && (
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    fontFamily: "Sora, sans-serif",
                    color: "#cbd5e1",
                  }}
                >
                  {norm.monthly_rent
                    ? `₱${Number(norm.monthly_rent).toLocaleString()}`
                    : "—"}
                </span>
                <span
                  style={{
                    fontSize: 9.5,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    padding: "2px 8px",
                    borderRadius: 999,
                    background:
                      norm.status === "occupied"
                        ? "#fef3c7"
                        : norm.status === "overdue"
                          ? "#fee2e2"
                          : "#27272a",
                    color:
                      norm.status === "occupied"
                        ? "#92400e"
                        : norm.status === "overdue"
                          ? "#991b1b"
                          : "#cbd5e1",
                  }}
                >
                  {norm.status || "vacant"}
                </span>
              </div>
            )}
            {hasActiveTicket && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  marginTop: 8,
                  paddingTop: 8,
                  borderTop: "1px solid #262f38",
                  color: "#fbbf24",
                  fontSize: 10.5,
                  fontWeight: 700,
                }}
              >
                <Wrench size={12} />
                Active Repair Ticket
              </div>
            )}
          </div>
        </Html>
      )}

      {/* 6. Maintenance Wrench Badge */}
      {!isGhosted &&
        hasActiveTicket &&
        !isHovered &&
        !(isOrbiting && isLowPower) && (
          <Html
            center
            position={[0, floorHeight * 0.8, pinZ]}
            zIndexRange={[12, 1]}
            style={{ pointerEvents: "none" }}
            occlude
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                background: "#f59e0b",
                color: "#fff",
                borderRadius: "50%",
                width: 20,
                height: 20,
                opacity: isDimmed ? 0.3 : 1,
                willChange: "transform",
              }}
            >
              <Wrench size={10} strokeWidth={3} />
            </div>
          </Html>
        )}
    </group>
  );
}

function Building({
  building,
  units,
  tickets = [],
  selectedUnitId,
  onSelectUnit,
  activeFloor,
  searchQuery,
  statusFilter = "all",
  pinMode = "auto",
  hoveredUnitId,
  onHover,
  isOrbiting,
  isLowPower,
  cutawayMode,
  wallFinish = "concrete",
  facadePhotos = {},
  facadeOpacity = 0.85,
  autoXRayOnSelect = true,
  siteContext = {},
  buildingAddress = "",
  isEditMode = false,
  onRoomDragStart,
  // null = normal generated building; "real" / "xray" = a scanned GLB model is
  // standing in for the generated walls, roofs and photo facade.
  shellMode = null,
}) {
  const floorHeight = Number(building?.architecture?.floor_height) || 2.6;
  const bounds = useMemo(
    () => computeBuildingBounds(units, floorHeight),
    [units, floorHeight]
  );

  const effectiveArchitecture = useMemo(
    () => ({
      floor_height: floorHeight,
      wall_material:
        building?.architecture?.wall_material || wallFinish || "stucco",
      exterior_color: building?.architecture?.exterior_color || "#e5dacb",
      railing_style: building?.architecture?.railing_style || "steel_grill",
      roof_type: building?.architecture?.roof_type || "gable",
      roof_material: building?.architecture?.roof_material || null,
      roofs: building?.architecture?.roofs || null,
    }),
    [building?.architecture, floorHeight, wallFinish]
  );

  // Group spaces by floor and solve topological walls, doors, windows, slabs, and stairs per floor
  const { floorLevels, maxFloor, floorTopologies } = useMemo(() => {
    const levels = Array.from(
      new Set(units.map((u) => Number(u.floor) || 1))
    ).sort((a, b) => a - b);
    const maxF = levels.length > 0 ? Math.max(...levels) : 1;
    const topos = new Map();
    for (const f of levels) {
      const floorSpaces = units.filter((u) => (Number(u.floor) || 1) === f);
      topos.set(
        f,
        solveFloorTopology(floorSpaces, f, units, effectiveArchitecture)
      );
    }
    return { floorLevels: levels, maxFloor: maxF, floorTopologies: topos };
  }, [units, effectiveArchitecture]);

  const showUnifiedRoof = !cutawayMode && activeFloor === "All" && !shellMode;

  return (
    <Bvh firstHitOnly>
      <group>
        {/* 1. Real-World Street, Sidewalk, Main Gate, Parking & Landmarks */}
        <SiteContext3D
          bounds={bounds}
          siteContext={siteContext}
          buildingAddress={buildingAddress}
        />

        {/* 2. Foundation Ground Plinth */}
        {units.length > 0 && (
          <group position={[bounds.centerX, 0.045, bounds.centerZ]}>
            <mesh receiveShadow={!isLowPower} raycast={() => null}>
              <boxGeometry
                args={[bounds.width + 0.9, 0.09, bounds.depth + 0.9]}
              />
              <meshStandardMaterial color={SLAB_COLOR} roughness={0.8} />
              {!isLowPower && (
                <Edges scale={1.001} threshold={20} color="#2b3947" />
              )}
            </mesh>
          </group>
        )}

        {/* 3. 4-Side Real Photo Facade Projection Shell (with Auto X-Ray Fade) */}
        {!shellMode && (
          <PhotoFacadeShell
            bounds={bounds}
            facadePhotos={facadePhotos}
            opacity={facadeOpacity}
            autoXRayActive={
              autoXRayOnSelect && Boolean(hoveredUnitId || selectedUnitId)
            }
            cutawayMode={cutawayMode}
          />
        )}

        {/* 4. Batched Floor-by-Floor BIM Architecture + Interactive Unit Hitboxes */}
        {floorLevels.map((f) => {
          // When isolating a specific floor (F1, F2...), hide floors above it so you look straight inside!
          if (activeFloor !== "All" && f > Number(activeFloor)) {
            return null;
          }
          const isGhosted =
            activeFloor !== "All" && f < Number(activeFloor);
          const isFloorCutaway =
            !shellMode &&
            (cutawayMode ||
              (activeFloor !== "All" && f === Number(activeFloor)));
          const topo = floorTopologies.get(f);
          if (!topo) return null;

          return (
            <group key={`bim_floor_${f}`}>
              {!shellMode && (
                <BatchedFloorArchitecture3D
                  topology={topo}
                  floorNumber={f}
                  floorHeight={floorHeight}
                  isCutaway={isFloorCutaway}
                  isGhosted={isGhosted}
                  isLowPower={isLowPower}
                  architecture={effectiveArchitecture}
                />
              )}

              {topo.spaces
                .filter(
                  (s) =>
                    !s.element_type ||
                    s.element_type === "unit" ||
                    s.element_type === "common_area" ||
                    isEditMode
                )
                .map((unit) => {
                  const hasActiveTicket = tickets.some(
                    (t) =>
                      (t.unit_id === unit.id || t.unitId === unit.id) &&
                      t.status !== "settled"
                  );
                  return (
                    <UnitHitboxVolume3D
                      key={unit.id}
                      unit={unit}
                      floorHeight={floorHeight}
                      isSelected={selectedUnitId === unit.id}
                      onClick={onSelectUnit}
                      activeFloor={activeFloor}
                      searchQuery={searchQuery}
                      statusFilter={statusFilter}
                      // Inside an opaque real model the boxes are hidden, so status
                      // pins are the main signal; show them all unless turned off.
                      pinMode={shellMode === "real" && pinMode === "auto" ? "all" : pinMode}
                      hoveredUnitId={hoveredUnitId}
                      onHover={onHover}
                      isEditMode={isEditMode}
                      onDragStart={onRoomDragStart}
                      hasActiveTicket={hasActiveTicket}
                      isOrbiting={isOrbiting}
                      isLowPower={isLowPower}
                      isCutaway={isFloorCutaway}
                      volumeHidden={shellMode === "real"}
                    />
                  );
                })}
            </group>
          );
        })}

        {/* 5. Unified Whole-Building Roofs (Gable, Hip, Shed, or Flat Parapet + Bulkhead) */}
        {showUnifiedRoof && units.length > 0 && (
          <BuildingRoofs3D
            building={{ ...building, architecture: effectiveArchitecture }}
            allSpaces={units}
            maxFloor={maxFloor}
            floorHeight={floorHeight}
            isGhosted={false}
            isLowPower={isLowPower}
          />
        )}
      </group>
    </Bvh>
  );
}

// ─── Ground + grid ───────────────────────────────────────────────────────────
function Ground({ onGroundClick }) {
  return (
    <group>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.01, 0]}
        onClick={(e) => {
          e.stopPropagation();
          if (onGroundClick) onGroundClick();
        }}
      >
        <planeGeometry args={[60, 60]} />
        <meshBasicMaterial color={GROUND_COLOR} />
      </mesh>
      <gridHelper args={[60, 30, 0x38bdf8, 0x223244]} position={[0, 0.005, 0]} />
    </group>
  );
}

// ─── Number input that tolerates typing (empty / partial values) ─────────────
// Commits every valid in-range value live, and clamps whatever is left on blur,
// instead of snapping back to a default on each keystroke.
function NumberField({ value, onCommit, min, max, step = 0.1 }) {
  const [draft, setDraft] = useState(null); // null = show the real value
  const committed = useRef(null);
  const shown = draft ?? String(Math.round(Number(value) * 100) / 100);
  // Leaving the field reports the same number again, which must not become an undo step.
  const commit = (n) => {
    if (n === committed.current || Math.abs(n - Number(shown === draft ? value : shown)) < 0.005) return;
    committed.current = n;
    onCommit(n);
  };
  return (
    <input
      type="number"
      inputMode="decimal"
      step={step}
      min={min}
      max={max}
      value={shown}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = parseFloat(e.target.value);
        if (Number.isFinite(n) && n >= min && n <= max) commit(n);
      }}
      onBlur={() => {
        if (draft !== null) {
          const n = parseFloat(draft);
          if (Number.isFinite(n)) commit(Math.min(max, Math.max(min, n)));
        }
        committed.current = null;
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      className="w-full bg-[#0b0f13] border border-[#262f38] rounded-xl px-2.5 py-1.5 text-[12px] font-['Sora'] tabular-nums text-[#f0f6fc] outline-none focus:border-[#2270b8]"
    />
  );
}

// ─── Drag-to-move for rooms in the layout studio ─────────────────────────────
// A room's pointerdown calls apiRef.current.start(...). From there we track the mouse on
// `window`, project it onto a horizontal plane at the grab height, and report the new
// room centre. Nothing happens until the pointer moves a few pixels, so a plain click
// still just selects. Orbit rotate/pan are switched off by the parent while the cursor is
// over a room, which is why the controls never fight the drag.
function RoomDragController({ apiRef, onBegin, onMove, onEnd }) {
  const { gl, camera, invalidate } = useThree();
  useEffect(() => {
    const raycaster = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    const ndc = new THREE.Vector2();
    let drag = null;

    const project = (e) => {
      const rect = gl.domElement.getBoundingClientRect();
      ndc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      plane.constant = -drag.planeY;
      return raycaster.ray.intersectPlane(plane, hit) ? hit : null;
    };

    const move = (e) => {
      if (!drag) return;
      if (!drag.active) {
        if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 5) return;
        drag.active = true;
        gl.domElement.style.cursor = "grabbing";
        onBegin(drag.id);
      }
      const p = project(e);
      if (p) {
        onMove(drag.id, p.x + drag.offX, p.z + drag.offZ);
        invalidate();
      }
    };

    const up = () => {
      if (!drag) return;
      const wasActive = drag.active;
      drag = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      gl.domElement.style.cursor = "";
      if (wasActive) onEnd();
    };

    apiRef.current = {
      start(id, roomX, roomZ, point, nativeEvent) {
        if (drag) return;
        drag = {
          id,
          planeY: point.y,
          offX: roomX - point.x,
          offZ: roomZ - point.z,
          startX: nativeEvent.clientX,
          startY: nativeEvent.clientY,
          active: false,
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", up);
      },
    };

    return () => {
      apiRef.current = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      gl.domElement.style.cursor = "";
      drag = null;
    };
  }, [gl, camera, invalidate, apiRef, onBegin, onMove, onEnd]);
  return null;
}

const siteContextOf = (building) =>
  building?.site_context || {
    streetName: building?.address ? building.address.split(",")[0].trim() : "",
    streetSide: "front",
    showMainGate: true,
    parkingSide: "right",
    landmarks: [
      { id: "default_guard", label: "Main Gate / Guard", position: "front-left" },
    ],
  };

// ─── Agent Blueprint Importer & Multi-Story Architectural Presets Modal ──────
// `blockedRooms`: rooms whose tenant or bills would be deleted; while there are any, nothing can be loaded.
function BlueprintImportModal({ building, editorRooms, blockedRooms, onApplyRooms, onClose }) {
  const blocked = blockedRooms.length > 0;
  const [tab, setTab] = useState("presets"); // "presets" | "json"
  const [jsonText, setJsonText] = useState("");
  const [jsonError, setJsonError] = useState("");
  const [copied, setCopied] = useState(false);

  const handleLoadPreset = async (preset) => {
    const generated = preset.generateRooms();
    if (await onApplyRooms(generated, preset.architecture || null)) onClose();
  };

  const handleApplyJson = async () => {
    setJsonError("");
    if (!jsonText.trim()) {
      setJsonError("Paste the Agent Blueprint JSON first.");
      return;
    }
    let blueprint;
    try {
      blueprint = parseAgentBlueprintJSON(jsonText);
    } catch (err) {
      setJsonError(
        err instanceof SyntaxError
          ? "This text is not a complete blueprint. Copy all of it, from the first { to the last }, and paste it again."
          : err.message || "This blueprint can't be read."
      );
      return;
    }
    if (await onApplyRooms(blueprint.rooms, blueprint.architecture || null)) onClose();
  };

  const handleCopyCurrent = async () => {
    try {
      const str = serializeBlueprintJSON(building, editorRooms);
      await navigator.clipboard.writeText(str);
      setJsonText(str);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      console.error("Failed to copy JSON:", e);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[105] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-[#0d1117] border border-white/15 rounded-3xl shadow-2xl text-white">
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-2xl bg-[#2270b8]/20 border border-[#2270b8]/40 flex items-center justify-center text-[#479de9]">
              <Sparkles size={19} />
            </div>
            <div>
              <h2 className="text-[16px] font-bold text-white font-['Sora']">
                Architectural Templates & Agent Blueprint Importer
              </h2>
              <p className="text-[12px] text-white/45 font-['Manrope']">
                Load a multi-story building with hallways & balconies, or paste a free Agent-drafted blueprint
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-white/50 hover:text-white transition cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 pt-4 flex gap-2">
          <button
            type="button"
            onClick={() => setTab("presets")}
            className={`px-4 py-2 rounded-xl text-[12px] font-bold font-['Manrope'] transition cursor-pointer ${
              tab === "presets"
                ? "bg-[#2270b8] text-white shadow-sm"
                : "bg-white/5 text-zinc-400 hover:text-white hover:bg-white/10"
            }`}
          >
            1-Click Complex Templates
          </button>
          <button
            type="button"
            onClick={() => setTab("json")}
            className={`px-4 py-2 rounded-xl text-[12px] font-bold font-['Manrope'] transition cursor-pointer ${
              tab === "json"
                ? "bg-[#2270b8] text-white shadow-sm"
                : "bg-white/5 text-zinc-400 hover:text-white hover:bg-white/10"
            }`}
          >
            Paste Agent Blueprint JSON (Free Photo-to-3D)
          </button>
        </div>

        {blocked && (
          <div role="note" className="mx-6 mt-4 rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4 text-[12px] leading-relaxed text-amber-100 font-['Manrope']">
            <p className="font-bold text-amber-200">Templates and blueprints are switched off for this building</p>
            <p className="mt-1">
              Loading one replaces every room, and {nameRooms(blockedRooms)} {blockedRooms.length === 1 ? "has" : "have"} a tenant or
              past bills that would be deleted too.
            </p>
            <p className="mt-1">
              You can still change this layout room by room. To use a template, add a new property and load it there.
            </p>
          </div>
        )}

        {tab === "presets" ? (
          <div className="p-6 space-y-3.5">
            {ARCHITECTURAL_PRESETS.map((preset) => (
              <div
                key={preset.id}
                className="rounded-2xl bg-white/[0.03] border border-white/10 hover:border-[#2270b8]/60 p-4 transition flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] font-bold text-white font-['Sora']">{preset.name}</span>
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#2270b8]/20 text-[#479de9] border border-[#2270b8]/30">
                      {preset.badge}
                    </span>
                  </div>
                  <p className="text-[11.5px] font-semibold text-zinc-300 font-['Manrope']">{preset.subtitle}</p>
                  <p className="text-[11.5px] text-zinc-400 font-['Manrope'] leading-relaxed">{preset.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleLoadPreset(preset)}
                  disabled={blocked}
                  className="shrink-0 disabled:opacity-40 disabled:cursor-not-allowed px-4 py-2.5 rounded-xl bg-[#2270b8] hover:bg-[#3186d6] text-white text-[12px] font-bold font-['Manrope'] transition shadow-md active:scale-95 cursor-pointer"
                >
                  Load Template →
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-6 space-y-4">
            <div className="rounded-2xl bg-[#2270b8]/10 border border-[#2270b8]/25 p-4 text-[12px] text-zinc-300 font-['Manrope'] space-y-1.5">
              <div className="font-bold text-white flex items-center gap-1.5">
                <Sparkles size={14} className="text-[#479de9]" />
                <span>How Free Agent-Side Photo-to-3D Works:</span>
              </div>
              <p className="text-white/70 leading-relaxed">
                1. Drop photos of your building&apos;s <strong>Front, Sides, Back</strong> (or a floorplan sketch) into the Antigravity chat.<br />
                2. The Agent analyzes the architecture for free and either injects it directly or gives you a Blueprint JSON.<br />
                3. Paste the JSON below and click <strong>Apply Blueprint</strong> to generate all floors, hallways, stairs, balconies, and clickable rooms!
              </p>
            </div>

            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 font-['Manrope']">
                Blueprint JSON Payload
              </label>
              <button
                type="button"
                onClick={handleCopyCurrent}
                className="flex items-center gap-1.5 text-[11px] font-semibold text-[#479de9] hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 px-2.5 py-1 rounded-lg transition cursor-pointer"
              >
                <Copy size={12} />
                <span>{copied ? "Copied Current Layout!" : "Export Current Layout JSON"}</span>
              </button>
            </div>

            <textarea
              rows={8}
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              placeholder={'{\n  "name": "Sunset Residences",\n  "rooms": [\n    { "unit_label": "Unit 101", "floor": 1, "element_type": "unit", "x": -3, "z": 0, "width": 3, "depth": 3.2, "has_balcony": true, "balcony_side": "S" }\n  ]\n}'}
              className="w-full rounded-2xl bg-black/50 border border-white/15 focus:border-[#2270b8] p-3.5 text-[12px] font-mono text-emerald-300 placeholder-zinc-600 outline-none"
            />

            {jsonError && (
              <div className="text-[12px] font-semibold text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3.5 py-2">
                {jsonError}
              </div>
            )}

            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-300 text-[12px] font-semibold font-['Manrope'] transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApplyJson}
                disabled={blocked}
                className="disabled:opacity-40 disabled:cursor-not-allowed px-5 py-2.5 rounded-xl bg-[#2270b8] hover:bg-[#3186d6] text-white text-[12px] font-bold font-['Manrope'] shadow-lg transition cursor-pointer"
              >
                Apply Blueprint to 3D Scene →
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── 3D Builder Guide Modal ──────────────────────────────────────────────────
function BuilderGuideModal({ onClose }) {
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const sections = [
    {
      icon: <Sparkles size={16} className="text-[#479de9]" />,
      title: "Agent Photo-to-3D & Complex Templates",
      tips: [
        'Click "AI Blueprint / Presets" in the bottom dock to load multi-story dorms/apartments with hallways, balconies & stairs',
        "Or drop Front, Side, and Back photos in your Antigravity chat to have the Agent generate a custom Blueprint JSON for free",
        'Toggle between "Exterior Shell" and "Cutaway Dollhouse" in the top bar anytime to see inside rooms and corridors',
      ],
    },
    {
      icon: <MousePointer size={16} className="text-[#479de9]" />,
      title: "Selecting & Moving Elements",
      tips: [
        "Click any room, hallway, or stairwell block in the 3D scene to select it",
        "Drag a room with the mouse to move it (it snaps to a 0.5 m grid), or use the nudge arrows / keyboard arrow keys (Shift = 2 m)",
        "Type Width and Depth in the inspector to resize, press Rotate to swap them, Ctrl+D duplicates, Delete removes, Ctrl+Z / Ctrl+Shift+Z undo and redo, Ctrl+S saves",
      ],
    },
    {
      icon: <Plus size={16} className="text-[#479de9]" />,
      title: "Adding Rooms, Hallways, Balconies & Stairs",
      tips: [
        'Use "+ Room", "+ Hallway", and "+ Stairs" in the bottom toolbar to add architectural blocks',
        "In the right inspector, enable a Private Balcony (Front, Back, Left, or Right) on any rentable unit",
        "Hallways and Stairwells visually connect your building in 3D/2D without counting as rentable units in your ledger",
      ],
    },
  ];

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-[#0d1117] border border-white/10 rounded-3xl shadow-2xl">
        <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-white/8">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-[#2270b8]/20 border border-[#2270b8]/30 flex items-center justify-center">
              <HelpCircle size={18} className="text-[#479de9]" />
            </div>
            <div>
              <h2 className="text-[16px] font-bold text-white font-['Sora']">3D Layout Builder — Guide</h2>
              <p className="text-[12px] text-white/40 font-['Manrope']">How to design cutaway rooms, hallways, balconies & stairs</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="h-8 w-8 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-white/50 hover:text-white transition"
          >
            <X size={16} />
          </button>
        </div>

        <div className="mx-6 mt-5 bg-[#2270b8]/10 border border-[#2270b8]/20 rounded-2xl px-4 py-3 flex items-start gap-3">
          <Info size={14} className="text-[#479de9] shrink-0 mt-0.5" />
          <p className="text-[12px] text-white/60 font-['Manrope'] leading-relaxed">
            <span className="text-white font-semibold">Camera controls work anytime:</span> Left-drag to orbit · Right-drag to pan · Scroll wheel to zoom.
            Use the <span className="text-white font-semibold">Iso / Top / Front</span> presets in the bottom toolbar to quickly reset the angle.
          </p>
        </div>

        <div className="px-6 py-5 space-y-4">
          {sections.map((s, i) => (
            <div key={i} className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4">
              <div className="flex items-center gap-2 mb-3">
                <div className="h-7 w-7 rounded-lg bg-[#2270b8]/15 border border-[#2270b8]/20 flex items-center justify-center shrink-0">
                  {s.icon}
                </div>
                <span className="text-[13px] font-bold text-white font-['Sora']">{s.title}</span>
              </div>
              <ul className="space-y-1.5">
                {s.tips.map((tip, j) => (
                  <li key={j} className="flex items-start gap-2">
                    <span className="text-[#479de9] text-[10px] mt-[3px] shrink-0">▸</span>
                    <span className="text-[12px] text-white/55 font-['Manrope'] leading-relaxed">{tip}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="px-6 pb-6">
          <button
            onClick={onClose}
            className="w-full py-2.5 rounded-xl bg-[#2270b8] hover:bg-[#3186d6] text-white text-[13px] font-bold font-['Manrope'] transition shadow-lg"
          >
            Got it — start building!
          </button>
        </div>
      </div>
    </div>
  );
}

class WebGLErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, info) {
    console.error("3D Canvas Error:", error, info);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0b0f13] text-white p-6 text-center z-10">
          <div className="max-w-md rounded-2xl bg-zinc-900 border border-white/15 p-6 shadow-2xl">
            <h3 className="text-[16px] font-bold font-['Sora'] text-white">3D Scene Issue</h3>
            <p className="mt-2 text-[12px] text-zinc-300 font-['Manrope']">
              {this.state.error?.message || "WebGL could not be initialized."}
            </p>
            <div className="mt-4 flex items-center justify-center gap-2.5">
              {this.props.onSwitchTo2D && (
                <button
                  onClick={() => {
                    this.setState({ hasError: false, error: null });
                    this.props.onSwitchTo2D();
                  }}
                  className="px-4 py-2 rounded-xl bg-[#2270b8] hover:bg-[#3186d6] text-white text-[12px] font-bold transition cursor-pointer shadow-lg"
                >
                  Switch to 2D Blueprint
                </button>
              )}
              <button
                onClick={() => this.setState({ hasError: false, error: null })}
                className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-[12px] font-semibold border border-white/10 transition cursor-pointer"
              >
                Retry 3D Scene
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// See SpatialView.jsx for what `building.is_draft`, onCreateBuilding, onCancelNewBuilding and
// onDirtyChange mean. SpatialView also gives this component a new key for every building.
export default function Visualizer3D({
  building,
  units: storedUnits,
  selectedUnitId,
  onSelectUnit,
  onBack,
  makeRoomId,
  onSaveLayout,
  onUpdateBuilding,
  onCreateBuilding,
  onCancelNewBuilding,
  onDirtyChange,
}) {
  // Colours and counts follow the bills, like the dashboard, not a label nobody updated.
  const units = useMemo(
    () =>
      storedUnits.map((u) => {
        if (!isRentable(u)) return u;
        const standing = unitStanding(u);
        const status = standing === "vacant" || standing === "overdue" ? standing : "occupied";
        return status === u.status ? u : { ...u, status };
      }),
    [storedUnits]
  );

  const [editMode, setEditMode] = useState(false);
  // Loaded without server rendering, so the browser can be asked right away
  const [isWebGLSupported] = useState(checkWebGLSupport);
  const [viewMode, setViewMode] = useState(isWebGLSupported ? "3d" : "2d");
  const [cutawayMode, setCutawayMode] = useState(false); // false = Exterior Shell, true = Dollhouse Cutaway

  const [showBuilderGuide, setShowBuilderGuide] = useState(false);
  const [showBlueprintModal, setShowBlueprintModal] = useState(false);
  const [showSiteFacadeModal, setShowSiteFacadeModal] = useState(false);
  const [savingSiteFacade, setSavingSiteFacade] = useState(false);

  // ── Real-World Familiarity: Facade Photos, PBR Finish & Street/Landmark Context
  const [facadePhotos, setFacadePhotos] = useState(() => building?.facade_photos || {});
  const [facadeOpacity, setFacadeOpacity] = useState(() => building?.facade_opacity ?? 0.85);
  const [autoXRayOnSelect, setAutoXRayOnSelect] = useState(true);
  // Walls have one source, architecture.wall_material. wall_finish is where the photo dialog
  // used to save it. wallDraft is a choice in that dialog that is not saved yet.
  const savedWallFinish = building?.architecture?.wall_material || building?.wall_finish || "concrete";
  const [wallDraft, setWallDraft] = useState(null);
  const [siteContext, setSiteContext] = useState(() => siteContextOf(building));
  const siteDialogStart = useRef(null);

  const openSiteDialog = () => {
    siteDialogStart.current = { facadePhotos, facadeOpacity, siteContext };
    setShowSiteFacadeModal(true);
  };

  // Everything in that dialog previews live, so closing it without saving has to put it back.
  const closeSiteDialog = async () => {
    const start = siteDialogStart.current;
    const changed =
      wallDraft !== null ||
      JSON.stringify(start) !== JSON.stringify({ facadePhotos, facadeOpacity, siteContext });
    if (
      changed &&
      !(await confirmDialog({
        title: "Close without saving?",
        message: "Your new photos and street details will be lost.",
        confirmLabel: "Close without saving",
        cancelLabel: "Go back",
        tone: "danger",
      }))
    ) return;
    if (start) {
      setFacadePhotos(start.facadePhotos);
      setFacadeOpacity(start.facadeOpacity);
      setSiteContext(start.siteContext);
    }
    setWallDraft(null);
    setShowSiteFacadeModal(false);
  };

  const handlePersistSiteAndFacade = async () => {
    setSavingSiteFacade(true);
    try {
      await onUpdateBuilding?.({
        facade_photos: facadePhotos,
        facade_opacity: facadeOpacity,
        site_context: siteContext,
        ...(wallDraft
          ? { architecture: { ...DEFAULT_ARCHITECTURE, ...(building?.architecture || {}), wall_material: wallDraft } }
          : {}),
      });
      setWallDraft(null);
      setShowSiteFacadeModal(false);
      toast("Photos and street details saved");
    } catch (err) {
      console.error("Failed to save facade photos & street context:", err);
      toast.error("The photos and street details weren't saved. Check your connection and try again.");
    } finally {
      setSavingSiteFacade(false);
    }
  };

  // Previews the wall chosen in the photo dialog before it is saved
  const viewBuilding = useMemo(
    () => (wallDraft ? { ...building, architecture: { ...(building?.architecture || {}), wall_material: wallDraft } } : building),
    [building, wallDraft]
  );

  const hasAnyFacadePhoto = Boolean(
    facadePhotos?.front || facadePhotos?.back || facadePhotos?.left || facadePhotos?.right
  );

  // ── Real Building Model (scanned / architect GLB shown around the units)
  const [shellView, setShellView] = useState("real"); // "real" | "xray" | "units"
  const [showShellPanel, setShowShellPanel] = useState(false);
  const [shellDraft, setShellDraft] = useState(() => building?.shell_model || null);
  // Load result is keyed by model URL so swapping models never shows stale stats/errors.
  const [shellStatus, setShellStatus] = useState({ url: null, stats: null, error: false });
  const [savingShell, setSavingShell] = useState(false);

  // Reset when switching to a different property (adjust-state-on-prop-change pattern).
  const [shellBuildingId, setShellBuildingId] = useState(building?.id);
  if (shellBuildingId !== building?.id) {
    setShellBuildingId(building?.id);
    setShellDraft(building?.shell_model || null);
    setShowShellPanel(false);
    setShellView("real");
  }

  // While the panel is open, render the unsaved draft so alignment is live.
  const activeShell = showShellPanel ? shellDraft : building?.shell_model || null;
  const shellStatusCurrent = shellStatus.url === activeShell?.url;
  const shellStats = shellStatusCurrent ? shellStatus.stats : null;
  const shellModelError = shellStatusCurrent && shellStatus.error;
  const shellUrl = activeShell?.url || null;
  // Saved models are references that have to be turned into something the loader can fetch.
  const { url: shellFileUrl, error: shellFileError } = useStoredFileUrl(shellUrl);
  const shellLoadError = Boolean(shellModelError || shellFileError);
  const handleShellStats = useCallback(
    (stats) => setShellStatus({ url: shellUrl, stats, error: false }),
    [shellUrl]
  );
  const handleShellError = useCallback(
    () => setShellStatus({ url: shellUrl, stats: null, error: true }),
    [shellUrl]
  );

  const openShellPanel = () => {
    setShellDraft(building?.shell_model || null);
    setShowShellPanel(true);
    setViewMode("3d");
    setCutawayMode(false);
    setShellView("xray"); // see the units inside while lining things up
  };

  // A model that was uploaded but never saved would only take up space.
  const discardShellUpload = () => {
    const uploaded = shellDraft?.url;
    if (uploaded && uploaded !== building?.shell_model?.url) {
      deleteStoredFile(uploaded).catch((err) => console.warn("Unused model was not removed:", err));
    }
  };

  const closeShellPanel = () => {
    discardShellUpload();
    setShowShellPanel(false);
    setShellDraft(building?.shell_model || null);
    setShellView("real");
  };

  const persistShell = async (value) => {
    setSavingShell(true);
    const previous = building?.shell_model?.url;
    try {
      await onUpdateBuilding?.({ shell_model: value });
      setShowShellPanel(false);
      setShellView("real");
      toast(value ? "Building model saved" : "Building model removed");
      if (previous && previous !== value?.url) {
        deleteStoredFile(previous).catch((err) => console.warn("Old model was not removed:", err));
      }
    } catch (err) {
      console.error("Failed to save real building model:", err);
      toast.error("The building model wasn't saved. Check your connection and try again.");
    } finally {
      setSavingShell(false);
    }
  };

  const [showFirstEntryHint, setShowFirstEntryHint] = useState(false);
  const [navTipDismissed, setNavTipDismissed] = useState(false);
  const [mobileTipDismissed, setMobileTipDismissed] = useState(false);
  const hasShownHint = useRef(false);
  const [editorRooms, setEditorRooms] = useState([]);
  const [editorArchitecture, setEditorArchitecture] = useState(() => building?.architecture || null);
  // The rooms the stored roofs were drawn for (see fitRoofsToRooms)
  const [roofBaseRooms, setRoofBaseRooms] = useState([]);
  // Last saved { rooms, architecture }; what the studio compares with and saves against
  const [studioStart, setStudioStart] = useState(null);
  const [selectedEditorRoomId, setSelectedEditorRoomId] = useState(null);
  const [cameraPreset, setCameraPreset] = useState("isometric");
  const [isOrbiting, setIsOrbiting] = useState(false);
  const perfProfile = useMemo(() => checkDevicePerformance(), []);

  // ── Feature state: search, floor isolator, status filter, pin mode, hover, studio tab
  const [searchQuery, setSearchQuery] = useState("");
  const [activeFloor, setActiveFloor] = useState('All');
  const [statusFilter, setStatusFilter] = useState("all");
  const [pinMode, setPinMode] = useState("auto"); // "auto" | "all" | "off"
  const [hoveredUnitId, setHoveredUnitId] = useState(null);
  const [studioTab, setStudioTab] = useState("space"); // "space" | "building"

  const hasShell = Boolean(shellFileUrl) && !shellLoadError;
  // The real model replaces the generated exterior only in the normal 3D view;
  // Cutaway, 2D and Studio keep the generated building.
  const shellMode =
    hasShell && viewMode === "3d" && !cutawayMode && !editMode && shellView !== "units"
      ? shellView
      : null;
  const shellFloorHeight = Number(building?.architecture?.floor_height) || 2.6;
  const shellUnitBounds = useMemo(
    () => computeBuildingBounds(units, shellFloorHeight),
    [units, shellFloorHeight]
  );

  // Auto-focus the "space" tab when selecting a room in Studio mode
  const [tabRoomId, setTabRoomId] = useState(null);
  if (tabRoomId !== selectedEditorRoomId) {
    setTabRoomId(selectedEditorRoomId);
    if (selectedEditorRoomId) setStudioTab("space");
  }

  // ── Tickets for indicator
  const isDraft = Boolean(building?.is_draft);
  const { tickets } = useMaintenanceTickets(isDraft ? null : building?.id, building?.user_id);

  // Count only rentable units for the HUD badge
  const rentableUnitsCount = useMemo(() => {
    return units.filter(u => !u.element_type || u.element_type === "unit").length;
  }, [units]);

  // Live status counts for interactive bottom dock filter pills
  const statusCounts = useMemo(() => {
    const rentable = units.filter(
      (u) => !u.element_type || u.element_type === "unit"
    );
    let occupied = 0;
    let overdue = 0;
    let vacant = 0;
    let maintenance = 0;
    rentable.forEach((u) => {
      if (u.status === "occupied") occupied++;
      else if (u.status === "overdue") overdue++;
      else vacant++;
      const hasTicket = tickets.some(
        (t) => (t.unit_id === u.id || t.unitId === u.id) && t.status !== "settled"
      );
      if (hasTicket) maintenance++;
    });
    return { occupied, overdue, vacant, maintenance };
  }, [units, tickets]);

  // Live search match count
  const searchMatchCount = useMemo(() => {
    if (!searchQuery.trim()) return 0;
    const q = searchQuery.toLowerCase();
    return units.filter(
      (u) =>
        (!u.element_type || u.element_type === "unit") &&
        (u.unit_label?.toLowerCase().includes(q) ||
          u.tenant?.name?.toLowerCase().includes(q))
    ).length;
  }, [units, searchQuery]);

  // Derive unique floor list from units
  const floorList = useMemo(() => {
    const source = editMode ? editorRooms : units;
    return [...new Set(source.map((u) => Number(u.floor) || 1))].sort((a, b) => a - b);
  }, [units, editorRooms, editMode]);

  // The chosen floor can disappear (undo, deleting its last room). Showing "All" then beats a
  // roofless building with no button to bring the roof back.
  const visibleFloor = floorList.includes(Number(activeFloor)) ? Number(activeFloor) : "All";
  const shellClipHeight =
    visibleFloor !== "All" ? visibleFloor * shellFloorHeight + 0.02 : null;

  // The 2D plan always shows one floor, because floors drawn on top of each other can't be
  // read. It has its own choice, so going back to 3D doesn't show a cut-open building.
  const [planFloor, setPlanFloor] = useState(null);
  const shownPlanFloor = floorList.includes(planFloor)
    ? planFloor
    : visibleFloor !== "All" ? visibleFloor : floorList[0] ?? 1;
  const isPlanView = viewMode === "2d" && !editMode;

  const openPlanView = () => {
    const selected = units.find((u) => u.id === selectedUnitId);
    if (selected) setPlanFloor(Number(selected.floor) || 1);
    setViewMode("2d");
  };

  const handleSearchChange = (text) => {
    setSearchQuery(text);
    const q = text.trim().toLowerCase();
    if (!q || !isPlanView) return;
    // Someone living on another floor would otherwise look like no result at all.
    const floors = units
      .filter((u) => isRentable(u) && (u.unit_label?.toLowerCase().includes(q) || u.tenant?.name?.toLowerCase().includes(q)))
      .map((u) => Number(u.floor) || 1);
    if (floors.length > 0 && !floors.includes(shownPlanFloor)) setPlanFloor(Math.min(...floors));
  };

  // Setup card: for a draft that is not stored yet, for older records that were stored before
  // they got a name, and when the user edits the name. A blank name alone never means "new".
  const needsSetup = isDraft || (building?.is_new === true && !building?.name?.trim());
  const [showSetupCard, setShowSetupCard] = useState(needsSetup);
  const [setupIsNew, setSetupIsNew] = useState(needsSetup);
  const [setupName, setSetupName] = useState(building?.name || "");
  const [setupAddress, setSetupAddress] = useState(building?.address || "");
  const [setupSaving, setSetupSaving] = useState(false);
  const [setupError, setSetupError] = useState("");

  const openEditInfo = () => {
    setSetupName(building?.name || "");
    setSetupAddress(building?.address || "");
    setSetupError("");
    setSetupIsNew(false);
    setShowSetupCard(true);
  };

  const handleSetupSave = async (e) => {
    e.preventDefault();
    if (setupSaving || !setupName.trim()) return;
    setSetupSaving(true);
    setSetupError("");
    const details = { name: setupName.trim(), address: setupAddress.trim() };
    try {
      if (isDraft) {
        await onCreateBuilding(details);
      } else {
        await onUpdateBuilding?.({ ...details, is_new: false });
        setShowSetupCard(false);
      }
    } catch (err) {
      console.error("Failed to save building details:", err);
      setSetupError(
        isDraft
          ? "The building wasn't created. Check your connection and try again."
          : "The details weren't saved. Check your connection and try again."
      );
    } finally {
      setSetupSaving(false);
    }
  };

  // Never deletes: a stored building, even one without a name, may already have tenants.
  const handleSetupCancel = () => {
    if (!setupIsNew) setShowSetupCard(false);
    else if (isDraft) onCancelNewBuilding?.();
    else onBack?.();
  };

  // ── Undo / redo for the layout studio ────────────────────────────────────
  // A snapshot holds the rooms, the building style and the rooms its roofs belong to, because
  // a template replaces all three. One is pushed on every change, except:
  //  - while a 3D drag is running (one snapshot is pushed when the drag starts), and
  //  - when the same field of the same room changes again within 600 ms (typing a number).
  const undoStack = useRef([]);
  const redoStack = useRef([]);
  const prevSnapRef = useRef(null);
  const latestRef = useRef({ rooms: [], architecture: null, roofBase: [] });
  const dragActiveRef = useRef(false);
  const lastEditRef = useRef({ key: null, at: 0 });
  const sessionRef = useRef(0); // counts studio openings, so a late save result can't touch the next one
  const confirmedStartRef = useRef(null);
  const saveErrorToast = useRef(null);
  const [historyInfo, setHistoryInfo] = useState({ undo: 0, redo: 0 });
  const [isSaving, setIsSaving] = useState(false);
  const [syncPending, setSyncPending] = useState(false); // saved here, waiting for the internet
  const [notice, setNotice] = useState(null); // { title, message } with only an OK button
  const [isDraggingRoom, setIsDraggingRoom] = useState(false);

  const syncHistoryInfo = useCallback(() => {
    setHistoryInfo({ undo: undoStack.current.length, redo: redoStack.current.length });
  }, []);

  const pushUndo = useCallback((snap) => {
    undoStack.current.push(snap);
    if (undoStack.current.length > 60) undoStack.current.shift();
    redoStack.current = [];
  }, []);

  const resetHistory = () => {
    undoStack.current = [];
    redoStack.current = [];
    prevSnapRef.current = null;
    lastEditRef.current = { key: null, at: 0 };
    setHistoryInfo({ undo: 0, redo: 0 });
  };

  useEffect(() => {
    const snap = { rooms: editorRooms, architecture: editorArchitecture, roofBase: roofBaseRooms };
    latestRef.current = snap;
    if (!editMode) {
      prevSnapRef.current = null;
      return;
    }
    const prev = prevSnapRef.current;
    prevSnapRef.current = snap;
    if (prev === null || (prev.rooms === snap.rooms && prev.architecture === snap.architecture)) return;
    if (dragActiveRef.current) return;
    const edit = describeEdit(prev, snap);
    if (!edit) return;
    const now = Date.now();
    const last = lastEditRef.current;
    if (edit.key === null || edit.key !== last.key || now - last.at > 600) pushUndo(prev);
    lastEditRef.current = { key: edit.key, at: now };
    redoStack.current = [];
    syncHistoryInfo();
  }, [editorRooms, editorArchitecture, roofBaseRooms, editMode, pushUndo, syncHistoryInfo]);

  const applySnapshot = useCallback(
    (snap) => {
      prevSnapRef.current = snap; // so the effect above doesn't record this as a new edit
      lastEditRef.current = { key: null, at: 0 };
      setEditorRooms(snap.rooms);
      setEditorArchitecture(snap.architecture);
      setRoofBaseRooms(snap.roofBase);
      setSelectedEditorRoomId((id) => (snap.rooms.some((r) => r.id === id) ? id : null));
      syncHistoryInfo();
    },
    [syncHistoryInfo]
  );

  const undo = useCallback(() => {
    if (dragActiveRef.current) return;
    const snap = undoStack.current.pop();
    if (!snap) return;
    redoStack.current.push(latestRef.current);
    applySnapshot(snap);
  }, [applySnapshot]);

  const redo = useCallback(() => {
    if (dragActiveRef.current) return;
    const snap = redoStack.current.pop();
    if (!snap) return;
    undoStack.current.push(latestRef.current);
    applySnapshot(snap);
  }, [applySnapshot]);

  // ── Drag-to-move (see RoomDragController) ────────────────────────────────
  const dragApiRef = useRef(null);
  const dragStartRef = useRef(null); // { snap, room }

  const handleDragBegin = useCallback(
    (id) => {
      const snap = latestRef.current;
      dragActiveRef.current = true;
      dragStartRef.current = { snap, room: snap.rooms.find((r) => r.id === id) };
      setIsDraggingRoom(true);
    },
    []
  );

  const handleDragMove = useCallback((id, cx, cz) => {
    const startRoom = dragStartRef.current?.room;
    if (!startRoom) return;
    setEditorRooms((rooms) => {
      const room = rooms.find((r) => r.id === id);
      if (!room) return rooms;
      const { x, z } = dragTarget(startRoom, rooms, cx, cz);
      const from = normalizeSpace(startRoom);
      const backHome = Math.abs(x - from.x) < 1e-6 && Math.abs(z - from.z) < 1e-6;
      if (!backHome && Math.abs(x - room.x) < 1e-6 && Math.abs(z - room.z) < 1e-6) return rooms;
      if (backHome && room === startRoom) return rooms;
      return rooms.map((r) => (r.id === id ? (backHome ? startRoom : placeRoomAt(r, x, z)) : r));
    });
  }, []);

  const handleDragEnd = useCallback(() => {
    dragActiveRef.current = false;
    setIsDraggingRoom(false);
    // A drag that ended where it began changed nothing, so it gets no undo step.
    const start = dragStartRef.current?.snap;
    if (start && describeEdit(start, latestRef.current)) pushUndo(start);
    dragStartRef.current = null;
    lastEditRef.current = { key: null, at: 0 };
    syncHistoryInfo();
  }, [pushUndo, syncHistoryInfo]);

  const handleRoomDragStart = useCallback((room, point, nativeEvent) => {
    setSelectedEditorRoomId(room.id);
    dragApiRef.current?.start(room.id, room.x, room.z, point, nativeEvent);
  }, []);

  // Template roofs move and stretch with the rooms under them.
  const studioArchitecture = useMemo(() => {
    const roofs = fitRoofsToRooms(editorArchitecture?.roofs, roofBaseRooms, editorRooms);
    return roofs === (editorArchitecture?.roofs ?? null) ? editorArchitecture : { ...editorArchitecture, roofs };
  }, [editorArchitecture, roofBaseRooms, editorRooms]);

  // Compared with what is stored, not with the undo list: undoing everything means "saved".
  const architectureChanged = useMemo(
    () => Boolean(studioStart) && JSON.stringify(studioArchitecture) !== JSON.stringify(studioStart.architecture),
    [studioStart, studioArchitecture]
  );
  const roomsChanged = useMemo(() => {
    if (!studioStart || studioStart.rooms === editorRooms) return false;
    const { creates, updates, deletes } = layoutChanges(studioStart.rooms, editorRooms);
    return creates.length + updates.length + deletes.length > 0;
  }, [studioStart, editorRooms]);
  const hasUnsavedChanges = editMode && (roomsChanged || architectureChanged);

  // Tenant, rent and status are shown from the live records, never from a copy.
  const studioRooms = useMemo(() => {
    const live = new Map(units.map((u) => [u.id, u]));
    return editorRooms.map((room) => {
      const unit = live.get(room.id);
      if (!unit) return room;
      return { ...room, status: unit.status, tenant: unit.tenant, monthly_rent: unit.monthly_rent };
    });
  }, [editorRooms, units]);

  // Everyone whose data a template would delete
  const roomsWithRecords = useMemo(
    () =>
      storedUnits
        .filter((u) => {
          const { occupied, hasHistory } = unitRecords(u);
          return occupied || hasHistory;
        })
        .map((u) => u.unit_label || "a room")
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    [storedUnits]
  );

  // Warn before closing the tab with unsaved layout edits
  const closingLosesWork = hasUnsavedChanges || isSaving || syncPending;
  useEffect(() => {
    if (!closingLosesWork) return;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [closingLosesWork]);

  // Tells the app shell, which asks before it switches to another screen or client
  const reportDirtyRef = useRef(onDirtyChange);
  useEffect(() => { reportDirtyRef.current = onDirtyChange; });
  const isDirty = hasUnsavedChanges || (editMode && isSaving);
  useEffect(() => {
    if (!isDirty) return;
    reportDirtyRef.current?.(true);
    return () => reportDirtyRef.current?.(false);
  }, [isDirty]);

  // Clone the current building's units into local editor state
  const handleEnterEditMode = () => {
    if (isDraft) return; // nothing to save into until it has a name
    if (onSelectUnit) onSelectUnit(null);
    const rooms = storedUnits.map(toEditorRoom);
    const architecture = { ...DEFAULT_ARCHITECTURE, wall_material: savedWallFinish, ...(building?.architecture || {}) };
    if (architecture.roofs) architecture.roofs = repairStoredRoofs(architecture.roofs, rooms);
    sessionRef.current += 1;
    resetHistory();
    setEditorRooms(rooms);
    setRoofBaseRooms(rooms);
    setEditorArchitecture(architecture);
    setStudioStart({ rooms, architecture });
    confirmedStartRef.current = { rooms, architecture };
    setSelectedEditorRoomId(null);
    setEditMode(true);
    if (!hasShownHint.current) {
      hasShownHint.current = true;
      setShowFirstEntryHint(true);
      setTimeout(() => setShowFirstEntryHint(false), 5500);
    }
  };

  const leaveStudio = () => {
    sessionRef.current += 1;
    setEditMode(false);
    setSelectedEditorRoomId(null);
    setHoveredUnitId(null);
  };

  // Replace every room with a template or pasted blueprint. Resolves to true when it was loaded.
  const handleApplyBlueprintRooms = async (newRooms, newArch = null) => {
    if (roomsWithRecords.length > 0) {
      setNotice({
        title: "This building has tenants or bills",
        message: `Loading a template replaces every room, and the records of ${nameRooms(roomsWithRecords)} would be deleted too. Change the layout room by room, or add a new property and load the template there.`,
      });
      return false;
    }
    if (
      editorRooms.length > 0 &&
      !(await confirmDialog({
        title: `Replace ${editorRooms.length === 1 ? "the current room" : `all ${editorRooms.length} rooms`}?`,
        message: "The template takes the place of the current layout, including its roof and colours. You can undo this until you save.",
        confirmLabel: "Replace layout",
      }))
    ) return false;

    const rooms = newRooms.map((r) => ({ ...r, id: makeRoomId() }));
    setEditorRooms(rooms);
    setRoofBaseRooms(rooms);
    // Roofs drawn for the old rooms would float over the new ones
    setEditorArchitecture((prev) => (newArch ? { ...DEFAULT_ARCHITECTURE, ...newArch } : { ...prev, roofs: null }));
    setSelectedEditorRoomId(rooms[0]?.id || null);
    return true;
  };

  // Functional update of one room by id (safe inside async code and rapid events)
  const patchRoom = useCallback((id, patch) => {
    setEditorRooms((rooms) =>
      rooms.map((r) =>
        r.id === id ? (typeof patch === "function" ? patch(r) : { ...r, ...patch }) : r
      )
    );
  }, []);

  const addRooms = (newRooms) => {
    setEditorRooms((rooms) => [...rooms, ...newRooms]);
    setSelectedEditorRoomId(newRooms[0]?.id || null);
  };

  const targetFloorNow = () => (visibleFloor !== "All" ? visibleFloor : 1);

  const handleAddRoom = () => {
    const floor = targetFloorNow();
    const W = 3.0, D = 3.0;
    const spot = findFreeSpot(editorRooms, floor, W, D);
    addRooms([
      {
        id: makeRoomId(),
        unit_label: nextUnitLabel(editorRooms, floor),
        floor,
        element_type: "unit",
        status: "vacant",
        monthly_rent: 0,
        x: spot.x,
        z: spot.z,
        width: W,
        depth: D,
        height: 2.2,
        roof_type: "flat",
        material_type: "stucco",
        texture_url: null,
        wall_color: "#4a5a66",
        has_balcony: false,
        balcony_side: "S",
        balcony_depth: 1.0,
        tenant: null,
      },
    ]);
  };

  const handleAddHallway = () => {
    const floor = targetFloorNow();
    const W = 9.0, D = 1.5;
    const spot = findFreeSpot(editorRooms, floor, W, D);
    addRooms([
      {
        id: makeRoomId(),
        unit_label: `F${floor} Corridor`,
        floor,
        element_type: "balcony_walkway",
        status: "vacant",
        monthly_rent: 0,
        x: spot.x,
        z: spot.z,
        width: W,
        depth: D,
        height: 2.2,
        rotation: 0,
        roof_type: "flat",
        material_type: "concrete",
        texture_url: null,
        wall_color: "#334155",
        has_balcony: false,
        balcony_side: "S",
        balcony_depth: 1.0,
        tenant: null,
      },
    ]);
  };

  const handleAddStairwell = () => {
    const floor = targetFloorNow();
    const W = 2.5, D = 3.5;
    const spot = findFreeSpot(editorRooms, floor, W, D);
    addRooms([
      {
        id: makeRoomId(),
        unit_label: `F${floor} Stairs`,
        floor,
        element_type: "stairwell",
        status: "vacant",
        monthly_rent: 0,
        x: spot.x,
        z: spot.z,
        width: W,
        depth: D,
        height: 2.2,
        rotation: 0,
        roof_type: "flat",
        material_type: "concrete",
        texture_url: null,
        wall_color: "#475569",
        has_balcony: false,
        balcony_side: "S",
        balcony_depth: 1.0,
        tenant: null,
      },
    ]);
  };

  const handleAddLShape = () => {
    const floor = targetFloorNow();
    const baseW = 3.0, baseD = 3.0;
    const wingW = 3.0, wingD = 1.5;
    // Reserve room for the whole L (base + wing) so it never lands on existing rooms
    const spot = findFreeSpot(editorRooms, floor, baseW + wingW, baseD);
    const originX = spot.x - wingW / 2;
    const originZ = spot.z;
    const base = nextUnitLabel(editorRooms, floor);
    const baseNum = parseInt(base.replace(/\D/g, ""), 10);
    const common = {
      floor,
      element_type: "unit",
      status: "vacant",
      monthly_rent: 0,
      height: 2.2,
      roof_type: "flat",
      material_type: "stucco",
      texture_url: null,
      wall_color: "#4a5a66",
      has_balcony: false,
      balcony_side: "S",
      balcony_depth: 1.0,
      tenant: null,
    };
    addRooms([
      {
        ...common,
        id: makeRoomId(),
        unit_label: base,
        x: originX,
        z: originZ,
        width: baseW,
        depth: baseD,
      },
      {
        ...common,
        id: makeRoomId(),
        unit_label: `Unit ${baseNum + 1}`,
        x: originX + baseW / 2 + wingW / 2,
        z: originZ + baseD / 2 - wingD / 2,
        width: wingW,
        depth: wingD,
      },
    ]);
  };

  const explainOccupied = (unit, action) =>
    setNotice({
      title: `${unit.unit_label || "This room"} has a tenant`,
      message: `${action} would take the tenant and their bills out of your records. Move the tenant out first: close the studio, open the unit, and choose Move out.`,
    });

  const handleDeleteRoom = async () => {
    const id = selectedEditorRoomId;
    if (!id) return;
    const unit = storedUnits.find((u) => u.id === id);
    const { occupied, hasHistory, bills, pastTenants } = unitRecords(unit);
    if (occupied) {
      explainOccupied(unit, "Deleting this room");
      return;
    }
    if (hasHistory) {
      const lost = [
        bills > 0 && `${bills} ${bills === 1 ? "bill" : "bills"}`,
        pastTenants > 0 && `the history of ${pastTenants} past ${pastTenants === 1 ? "tenant" : "tenants"}`,
      ].filter(Boolean).join(" and ");
      const confirmed = await confirmDialog({
        title: `Delete ${unit.unit_label || "this room"}?`,
        message: `It is vacant, but ${lost} will be deleted with it once you save. After that it can't be undone.`,
        confirmLabel: "Delete room",
        tone: "danger",
      });
      if (!confirmed) return;
    }
    setEditorRooms((rooms) => rooms.filter((r) => r.id !== id));
    setSelectedEditorRoomId((current) => (current === id ? null : current));
  };

  const handleRoleChange = (role) => {
    const unit = storedUnits.find((u) => u.id === selectedEditorRoomId);
    // Only rentable rooms appear in the lists, so the tenant would disappear with the role.
    if (role !== "unit" && unitRecords(unit).occupied) {
      explainOccupied(unit, "Turning it into a shared space");
      return;
    }
    patchRoom(selectedEditorRoomId, { element_type: role });
  };

  const handleDuplicateRoom = () => {
    const src = studioRooms.find((r) => r.id === selectedEditorRoomId);
    if (!src) return;
    const copy = duplicateRoom(src, editorRooms, {
      makeId: makeRoomId,
      label:
        !src.element_type || src.element_type === "unit"
          ? nextUnitLabel(editorRooms, Number(src.floor) || 1)
          : `${src.unit_label || "Space"} copy`,
    });
    addRooms([copy]);
  };

  // Clone every room on the visible floor up onto the next floor (stacked plan)
  const handleCopyFloorUp = async () => {
    const from = targetFloorNow();
    const to = from + 1;
    if (
      editorRooms.some((r) => (Number(r.floor) || 1) === to) &&
      !(await confirmDialog({
        title: `Floor ${to} already has rooms`,
        message: `Add copies of floor ${from} on top of them?`,
        confirmLabel: "Add copies",
      }))
    ) return;
    const copies = copyFloor(studioRooms, from, to, makeRoomId);
    if (copies.length === 0) return;
    addRooms(copies);
    setActiveFloor(to);
  };

  const handleNudge = (dx, dz) => {
    const id = selectedEditorRoomId;
    if (!id) return;
    setEditorRooms((rooms) =>
      rooms.map((r) => (r.id === id ? moveRoom(r, dx, dz) : r))
    );
  };

  const handleSave = async () => {
    if (isSaving || dragActiveRef.current) return;
    if (!hasUnsavedChanges) {
      leaveStudio();
      if (!syncPending) toast.info("Nothing was changed, so there was nothing to save.");
      return;
    }

    const session = sessionRef.current;
    const sentState = latestRef.current;
    const saved = { rooms: editorRooms, architecture: studioArchitecture };
    let waiting = false;
    let waitingToast = null;
    const sameSession = () => sessionRef.current === session;

    setIsSaving(true);
    if (saveErrorToast.current) dismissToast(saveErrorToast.current);
    // Without internet this request only finishes after reconnecting, so stop blocking the
    // studio and say what is going on.
    const timer = setTimeout(() => {
      waiting = true;
      setIsSaving(false);
      setSyncPending(true);
      if (sameSession()) setStudioStart(saved);
      waitingToast = toast.info(
        "No connection right now. The layout will be saved as soon as you're back online. Keep this page open until then.",
        { duration: 0 }
      );
    }, navigator.onLine === false ? 0 : SAVE_PATIENCE_MS);

    try {
      const { missing, kept } = await onSaveLayout({
        startRooms: studioStart.rooms,
        rooms: saved.rooms,
        architecture: architectureChanged ? saved.architecture : null,
      });
      clearTimeout(timer);

      if (sameSession()) {
        confirmedStartRef.current = saved;
        const latest = latestRef.current;
        const editedSince = latest.rooms !== sentState.rooms || latest.architecture !== sentState.architecture;
        // An edit that slipped in while saving, or work continued offline: stay in the studio.
        if (!waiting && !editedSince) leaveStudio();
        else if (!waiting) setStudioStart(saved);
        toast(!waiting && editedSince ? "Layout saved, except for the change you made while it was saving." : "Layout saved");
      } else {
        toast("Layout saved");
      }
      if (missing.length > 0) {
        toast.info(`${nameRooms(missing)} ${missing.length === 1 ? "was" : "were"} removed on another device, so changes there were not saved.`);
      }
      if (kept.length > 0) {
        toast.info(`${nameRooms(kept)} got a tenant in the meantime and ${kept.length === 1 ? "was" : "were"} not deleted.`, { duration: 0 });
      }
    } catch (err) {
      clearTimeout(timer);
      console.error("Failed to save layout:", err);
      // Nothing was stored, so everything since the last successful save still has to be sent.
      if (sameSession()) setStudioStart(confirmedStartRef.current);
      saveErrorToast.current = toast.error(
        err?.code === "permission-denied"
          ? "You don't have permission to save this layout. Nothing was changed."
          : sameSession()
            ? "The layout wasn't saved. Your edits are still here, so try again."
            : "The layout wasn't saved. Please open the studio and make the changes again."
      );
    } finally {
      if (waitingToast) dismissToast(waitingToast);
      setIsSaving(false);
      setSyncPending(false);
    }
  };

  const handleDiscard = async () => {
    if (
      hasUnsavedChanges &&
      !(await confirmDialog({
        title: "Discard your changes?",
        message: "Everything you changed since the last save will be lost. This can't be undone.",
        confirmLabel: "Discard changes",
        cancelLabel: "Keep editing",
        tone: "danger",
      }))
    ) return;
    leaveStudio();
  };

  const selectedRoom = editorRooms.find(r => r.id === selectedEditorRoomId);
  // Every floor in use plus one more to build upwards
  const floorChoices = Array.from({ length: Math.max(1, ...floorList) + 1 }, (_, i) => i + 1);

  // ── Studio keyboard shortcuts ────────────────────────────────────────────
  // Handlers change every render, so the listener reads them from a ref.
  const shortcutActions = useRef({});
  useEffect(() => {
    shortcutActions.current = {
      save: handleSave,
      remove: handleDeleteRoom,
      duplicate: handleDuplicateRoom,
      nudge: handleNudge,
      undo,
      redo,
      deselect: () => setSelectedEditorRoomId(null),
    };
  });

  const anyModalOpen =
    showBuilderGuide || showBlueprintModal || showSiteFacadeModal || showSetupCard;

  useEffect(() => {
    if (!editMode || anyModalOpen || isSaving) return;
    const onKey = (e) => {
      // A question from this screen or from the app shell is open on top
      if (document.querySelector('[aria-modal="true"]')) return;
      const el = e.target;
      const tag = el?.tagName;
      const isInput = tag === "INPUT" && !["checkbox", "range"].includes(el.type);
      const typing = isInput || tag === "TEXTAREA" || el?.isContentEditable;
      // These use the plain arrow keys themselves, but Ctrl+Z means nothing to them
      const usesKeys = typing || tag === "SELECT" || (tag === "INPUT" && el.type === "range");
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const a = shortcutActions.current;

      if (mod && key === "s") {
        e.preventDefault();
        // Leaving the field stores what was typed; the save then runs with it.
        el?.blur?.();
        setTimeout(() => shortcutActions.current.save(), 0);
        return;
      }
      if (typing) return;
      if (mod && key === "z") {
        e.preventDefault();
        if (e.shiftKey) a.redo();
        else a.undo();
        return;
      }
      if (mod && key === "y") {
        e.preventDefault();
        a.redo();
        return;
      }
      if (mod && key === "d") {
        e.preventDefault();
        a.duplicate();
        return;
      }
      if (mod || usesKeys) return;
      if (key === "escape") {
        a.deselect();
      } else if (key === "delete" || key === "backspace") {
        e.preventDefault();
        a.remove();
      } else if (key.startsWith("arrow")) {
        e.preventDefault();
        const step = e.shiftKey ? 2 : 0.5;
        if (key === "arrowleft") a.nudge(-step, 0);
        else if (key === "arrowright") a.nudge(step, 0);
        else if (key === "arrowup") a.nudge(0, -step);
        else if (key === "arrowdown") a.nudge(0, step);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editMode, anyModalOpen, isSaving]);

  return (
    <div className="w-full h-full bg-[#0b0f13] relative font-sans">
      {!building ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0b0f13]">
          <Building2 size={48} className="mb-4 text-zinc-600 stroke-1" />
          <div className="text-[15px] font-semibold text-zinc-300 tracking-[-0.01em]">
            No Building Selected
          </div>
          <p className="mt-1 text-[12px] text-zinc-500">Pick a building from the dashboard</p>
        </div>
      ) : (
        <>
          {/* ── BUILDER GUIDE MODAL ──────────────────────────────────────── */}
          {showBuilderGuide && <BuilderGuideModal onClose={() => setShowBuilderGuide(false)} />}

          {/* ── AGENT BLUEPRINT & PRESETS MODAL ──────────────────────────── */}
          {showBlueprintModal && (
            <BlueprintImportModal
              building={{ ...building, architecture: studioArchitecture }}
              editorRooms={studioRooms}
              blockedRooms={roomsWithRecords}
              onApplyRooms={handleApplyBlueprintRooms}
              onClose={() => setShowBlueprintModal(false)}
            />
          )}

          {/* ── REAL PHOTO FACADE & STREET CONTEXT MODAL ─────────────────── */}
          <SiteAndFacadeModal
            isOpen={showSiteFacadeModal}
            onClose={closeSiteDialog}
            facadePhotos={facadePhotos}
            setFacadePhotos={setFacadePhotos}
            facadeOpacity={facadeOpacity}
            setFacadeOpacity={setFacadeOpacity}
            autoXRayOnSelect={autoXRayOnSelect}
            setAutoXRayOnSelect={setAutoXRayOnSelect}
            wallFinish={editMode ? editorArchitecture?.wall_material : wallDraft || savedWallFinish}
            setWallFinish={(finish) =>
              editMode
                ? setEditorArchitecture((prev) => ({ ...prev, wall_material: finish }))
                : setWallDraft(finish)
            }
            siteContext={siteContext}
            setSiteContext={setSiteContext}
            onPersistSiteAndFacade={handlePersistSiteAndFacade}
            isSaving={savingSiteFacade}
          />

          {/* ── Explains why something can't be done ──────────────────────── */}
          <Dialog
            open={Boolean(notice)}
            role="alertdialog"
            size="sm"
            title={notice?.title}
            onClose={() => setNotice(null)}
            footer={
              <button type="button" className={BUTTON.primary} data-autofocus="" onClick={() => setNotice(null)}>
                OK
              </button>
            }
          >
            <p className="text-[14px] leading-relaxed text-zinc-700">{notice?.message}</p>
          </Dialog>

          {/* Edits made during a save would be lost when the studio closes. handleSave takes
              this away again after a few seconds without a connection. */}
          {isSaving && <div className="absolute inset-0 z-40 cursor-wait" aria-hidden="true" />}

          {/* ── FIRST-ENTRY STUDIO HINT BANNER ───────────────────────────── */}
          {editMode && showFirstEntryHint && (
            <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 pointer-events-none animate-fade-down">
              <div className="pointer-events-auto flex items-center gap-3 hud-surface rounded-2xl px-4 py-2.5 border-[#2270b8]/60">
                <Info size={15} className="text-[#479de9] shrink-0" />
                <span className="text-[12.5px] text-[#f0f6fc] font-medium font-['Manrope']">
                  Click a room to edit · Drag it to move (snaps to 0.5 m) · Arrow keys nudge · Ctrl+Z undoes
                </span>
                <button
                  onClick={() => { setShowFirstEntryHint(false); setShowBuilderGuide(true); }}
                  className="press-scale ml-1 text-[11.5px] font-bold text-[#479de9] bg-[#2270b8]/20 border border-[#2270b8]/40 hover:bg-[#2270b8] hover:text-white px-2.5 py-1 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  Full Guide →
                </button>
                <button
                  onClick={() => setShowFirstEntryHint(false)}
                  title="Dismiss hint"
                  className="press-scale text-white/40 hover:text-white p-1 hover:bg-white/10 rounded-lg ml-0.5 cursor-pointer"
                >
                  <X size={13} />
                </button>
              </div>
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════
              ZONE 1: TOP ARCHITECTURAL HEADER BAR (Unified Wayfinding, Lens & Actions)
             ══════════════════════════════════════════════════════════════════ */}
          <div className="absolute top-3 inset-x-3 sm:top-4 sm:inset-x-4 z-30 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
            {/* ── Left Cluster: Wayfinding + Building Identity + Mode Badge ── */}
            <div className="pointer-events-auto flex items-center gap-2 hud-surface rounded-2xl p-1.5 pl-2.5 shrink-0 max-w-full">
              {onBack && !editMode && (
                <>
                  <button
                    type="button"
                    onClick={onBack}
                    aria-label="Back to property dashboard"
                    title="Back to property dashboard"
                    className="press-scale text-white/70 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] p-2 rounded-xl cursor-pointer"
                  >
                    <ArrowLeft size={15} />
                  </button>
                  <div className="h-5 w-px bg-[#262f38]" />
                </>
              )}

              <div className="flex flex-col leading-none px-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[13.5px] font-bold text-[#f0f6fc] tracking-[-0.02em] leading-none font-['Sora'] truncate max-w-[160px] sm:max-w-[220px]">
                    {building.name || "Untitled Building"}
                  </span>
                  {!editMode && (
                    <button
                      type="button"
                      onClick={openEditInfo}
                      aria-label="Edit building name and address"
                      title="Edit building name and address"
                      className="press-scale text-[#8b949e] hover:text-[#479de9] p-1 rounded-md cursor-pointer shrink-0"
                    >
                      <Pencil size={11.5} />
                    </button>
                  )}
                </div>
                <span className="mt-1 text-[10.5px] text-[#8b949e] font-['Manrope'] font-medium truncate max-w-[170px] sm:max-w-[230px]">
                  {editMode
                    ? "BIM v3.0 Architectural Studio"
                    : building.address || "No street address set"}
                </span>
              </div>

              <div className="h-5 w-px bg-[#262f38]" />

              {!editMode ? (
                <div className="rounded-xl border border-[#2270b8]/35 bg-[#2270b8]/15 px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.06em] text-[#479de9] font-['Sora'] tabular-nums whitespace-nowrap">
                  {rentableUnitsCount} Units
                </div>
              ) : (
                <div className="rounded-xl border border-amber-400/35 bg-amber-500/15 px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.06em] text-amber-300 font-['Sora'] whitespace-nowrap">
                  {hasUnsavedChanges ? "Studio · Unsaved" : syncPending ? "Waiting for internet" : "Studio Mode"}
                </div>
              )}
            </div>

            {/* ── Center Cluster: Unified 3-State Spatial Lens Switcher ── */}
            <div className="pointer-events-auto flex items-center hud-surface rounded-2xl p-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (isWebGLSupported) {
                    setViewMode("3d");
                    setCutawayMode(false);
                  }
                }}
                disabled={!isWebGLSupported}
                title="Exterior 3D Shell (Roofs, Facade Cladding, Balconies & Storefront)"
                className={`press-scale flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-bold font-['Manrope'] ${
                  viewMode === "3d" && !cutawayMode
                    ? "bg-[#2270b8] text-white shadow-sm"
                    : isWebGLSupported
                      ? "text-[#8b949e] hover:text-[#f0f6fc] hover:bg-white/[0.06] cursor-pointer"
                      : "text-zinc-600 opacity-40 cursor-not-allowed"
                }`}
              >
                <Building2 size={13} />
                <span>Exterior 3D</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (isWebGLSupported) {
                    setViewMode("3d");
                    setCutawayMode(true);
                  }
                }}
                disabled={!isWebGLSupported}
                title="Dollhouse Cutaway 3D (Open Roofs, Hollow Room Walls & Interior Furniture)"
                className={`press-scale flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-bold font-['Manrope'] ${
                  viewMode === "3d" && cutawayMode
                    ? "bg-[#2270b8] text-white shadow-sm"
                    : isWebGLSupported
                      ? "text-[#8b949e] hover:text-[#f0f6fc] hover:bg-white/[0.06] cursor-pointer"
                      : "text-zinc-600 opacity-40 cursor-not-allowed"
                }`}
              >
                <Eye size={13} />
                <span>Cutaway 3D</span>
              </button>

              {!editMode && (
                <button
                  type="button"
                  onClick={openPlanView}
                  title="2D Interactive Floorplan Blueprint"
                  className={`press-scale flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-bold font-['Manrope'] cursor-pointer ${
                    viewMode === "2d"
                      ? "bg-[#2270b8] text-white shadow-sm"
                      : "text-[#8b949e] hover:text-[#f0f6fc] hover:bg-white/[0.06]"
                  }`}
                >
                  <Grid size={13} />
                  <span>2D Plan</span>
                </button>
              )}
            </div>

            {/* ── Right Cluster: Search, Photo X-Ray, Site Context & Studio Actions ── */}
            <div className="pointer-events-auto flex flex-wrap items-center gap-2 shrink-0">
              {!editMode && (
                <div
                  className={`flex items-center gap-2 hud-surface rounded-2xl px-3 py-1.5 transition-colors ${
                    searchQuery
                      ? "border-[#2270b8] ring-2 ring-[#2270b8]/30"
                      : ""
                  }`}
                >
                  <Search size={13.5} className="text-[#8b949e] shrink-0" />
                  <input
                    type="text"
                    aria-label="Search tenant or unit"
                    value={searchQuery}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    placeholder="Find unit or tenant..."
                    className="bg-transparent outline-none text-[12px] text-[#f0f6fc] placeholder-[#8b949e] w-32 sm:w-40 font-['Manrope']"
                  />
                  {searchQuery && (
                    <span className="text-[10px] font-bold font-['Sora'] tabular-nums px-1.5 py-0.5 rounded-md bg-[#2270b8]/25 text-[#479de9] border border-[#2270b8]/40">
                      {searchMatchCount}
                    </span>
                  )}
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      aria-label="Clear search"
                      className="press-scale text-[#8b949e] hover:text-white p-0.5 cursor-pointer"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              )}

              {/* Quick Photo X-Ray Slider when facade photos exist */}
              {viewMode === "3d" && hasAnyFacadePhoto && !cutawayMode && (
                <div className="flex items-center gap-2 hud-surface rounded-2xl px-3 py-1.5 border-[#479de9]/35">
                  <span className="text-[10.5px] font-bold text-[#93c5fd] font-['Manrope']">
                    X-Ray
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={facadeOpacity}
                    onChange={(e) => setFacadeOpacity(parseFloat(e.target.value))}
                    title="Blend between Real Building Photo and 3D Status Rooms"
                    className="w-16 accent-[#479de9] cursor-pointer"
                  />
                  <span className="text-[10px] font-['Sora'] tabular-nums text-[#f0f6fc]/80 w-7 text-right">
                    {Math.round(facadeOpacity * 100)}%
                  </span>
                </div>
              )}

              {/* Real Building Model: Real / See-through / Units switch */}
              {viewMode === "3d" && !cutawayMode && !editMode && hasShell && (
                <div
                  role="group"
                  aria-label="Real building view"
                  className="flex items-center hud-surface rounded-2xl p-1"
                >
                  {[
                    { key: "real", label: "Real" },
                    { key: "xray", label: "See-through" },
                    { key: "units", label: "Units" },
                  ].map(({ key, label }) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={shellView === key}
                      onClick={() => setShellView(key)}
                      className={`press-scale px-2.5 py-1.5 rounded-xl text-[11px] font-bold font-['Manrope'] cursor-pointer ${
                        shellView === key
                          ? "bg-[#2270b8] text-white shadow-sm"
                          : "text-[#8b949e] hover:text-[#f0f6fc] hover:bg-white/[0.06]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}

              {viewMode === "3d" && !editMode && (
                <button
                  type="button"
                  onClick={showShellPanel ? closeShellPanel : openShellPanel}
                  title="Upload a scanned or architect 3D model of your building"
                  className="press-scale flex items-center gap-1.5 hud-surface hover:border-[#479de9]/50 text-[#f0f6fc] px-3 py-2 rounded-2xl text-[11.5px] font-bold font-['Manrope'] cursor-pointer"
                >
                  <Building2 size={13} className="text-[#479de9]" />
                  <span className="hidden sm:inline">Real building</span>
                </button>
              )}

              {/* Real Photos & Site Context Modal Trigger */}
              {viewMode === "3d" && (
                <button
                  type="button"
                  onClick={openSiteDialog}
                  title="Configure Front/Back/Side Facade Photos, Wall Finish & Street Landmarks"
                  className="press-scale flex items-center gap-1.5 hud-surface hover:border-[#479de9]/50 text-[#f0f6fc] px-3 py-2 rounded-2xl text-[11.5px] font-bold font-['Manrope'] cursor-pointer"
                >
                  <Camera size={13} className="text-[#479de9]" />
                  <span className="hidden sm:inline">Photos &amp; Site</span>
                </button>
              )}

              {!editMode ? (
                <button
                  type="button"
                  onClick={handleEnterEditMode}
                  title="Open 3D Architectural Studio to edit rooms, hallways, roofs, or import an AI Blueprint"
                  className="press-scale flex items-center gap-1.5 bg-[#2270b8] hover:bg-[#3186d6] text-white px-3.5 py-2 rounded-2xl text-[12px] font-bold font-['Manrope'] shadow-lg cursor-pointer"
                >
                  <Layers size={13.5} />
                  <span>Design Layout</span>
                </button>
              ) : (
                <div className="flex items-center gap-1.5 hud-surface rounded-2xl p-1">
                  <button
                    type="button"
                    onClick={undo}
                    disabled={historyInfo.undo === 0}
                    aria-label="Undo"
                    title="Undo (Ctrl+Z)"
                    className="press-scale flex items-center text-[#8b949e] enabled:hover:text-white enabled:hover:bg-white/[0.08] disabled:opacity-30 disabled:cursor-not-allowed p-1.5 rounded-xl cursor-pointer"
                  >
                    <Undo2 size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={redo}
                    disabled={historyInfo.redo === 0}
                    aria-label="Redo"
                    title="Redo (Ctrl+Shift+Z)"
                    className="press-scale flex items-center text-[#8b949e] enabled:hover:text-white enabled:hover:bg-white/[0.08] disabled:opacity-30 disabled:cursor-not-allowed p-1.5 rounded-xl cursor-pointer"
                  >
                    <Redo2 size={14} />
                  </button>
                  <div className="h-4 w-px bg-[#262f38]" />
                  <button
                    type="button"
                    onClick={() => setShowBlueprintModal(true)}
                    title="Load a multi-story architectural template or paste an Agent Blueprint JSON"
                    className="press-scale flex items-center gap-1.5 bg-[#0b3860] border border-[#479de9]/40 hover:bg-[#154e83] text-white px-3 py-1.5 rounded-xl text-[11.5px] font-bold font-['Manrope'] cursor-pointer"
                  >
                    <Sparkles size={13} className="text-[#479de9]" />
                    <span>AI Blueprint</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBuilderGuide(true)}
                    title="Open 3D Builder Guide (Esc to close)"
                    className="press-scale flex items-center gap-1 text-[#8b949e] hover:text-[#f0f6fc] hover:bg-white/[0.06] px-2.5 py-1.5 rounded-xl text-[11.5px] font-semibold font-['Manrope'] cursor-pointer"
                  >
                    <HelpCircle size={13.5} />
                    <span className="hidden md:inline">Guide</span>
                  </button>
                  <div className="h-4 w-px bg-[#262f38]" />
                  <button
                    type="button"
                    onClick={handleDiscard}
                    title="Discard unsaved changes and return to viewing mode"
                    className="press-scale flex items-center gap-1 text-[#8b949e] hover:text-white hover:bg-white/[0.08] px-2.5 py-1.5 rounded-xl text-[11.5px] font-semibold font-['Manrope'] cursor-pointer"
                  >
                    <X size={13} />
                    <span>Discard</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={isSaving}
                    title="Save all layout & architectural changes (Ctrl+S)"
                    className="press-scale flex items-center gap-1 bg-[#2270b8] enabled:hover:bg-[#3186d6] disabled:opacity-70 disabled:cursor-wait text-white px-3 py-1.5 rounded-xl text-[11.5px] font-bold font-['Manrope'] shadow-md cursor-pointer"
                  >
                    {isSaving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                    <span>{isSaving ? "Saving…" : "Save Layout"}</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Mobile tip banner (No raw emoji, clean SVG icon) */}
          {!mobileTipDismissed && (
            <div className="md:hidden absolute top-20 inset-x-3 z-20 pointer-events-none flex justify-center animate-fade-down">
              <div className="pointer-events-auto hud-surface text-[#8b949e] text-[11px] font-medium px-3.5 py-1.5 rounded-full flex items-center gap-2">
                <Info size={12} className="text-[#479de9] shrink-0" />
                <span>Pinch to zoom · One finger to orbit · Tap any room</span>
                <button
                  type="button"
                  onClick={() => setMobileTipDismissed(true)}
                  className="text-white/40 hover:text-white p-0.5 rounded cursor-pointer"
                  aria-label="Dismiss tip"
                >
                  <X size={12} />
                </button>
              </div>
            </div>
          )}

          {/* ── VIEW MODE NAVIGATION HINT (Bottom-Right, subtle) ────────────── */}
          {!editMode && viewMode === "3d" && !navTipDismissed && !selectedUnitId && (
            <div className="hidden lg:block absolute bottom-4 right-4 z-20 pointer-events-none">
              <div className="pointer-events-auto flex items-center gap-2 hud-surface rounded-xl px-3 py-1.5 text-white">
                <div className="flex items-center gap-1.5 text-[10.5px] font-['Manrope'] text-[#8b949e]">
                  <span className="flex items-center gap-1 text-[#f0f6fc] font-semibold">
                    <MousePointer size={11} className="text-[#479de9]" /> Drag
                  </span>
                  <span>orbit</span>
                  <span className="text-white/20">·</span>
                  <span>Right-drag pan</span>
                  <span className="text-white/20">·</span>
                  <span>Scroll zoom</span>
                </div>
                <button
                  type="button"
                  onClick={() => setNavTipDismissed(true)}
                  aria-label="Dismiss navigation tip"
                  title="Dismiss navigation tip"
                  className="press-scale ml-1 text-[#8b949e] hover:text-white p-0.5 rounded cursor-pointer"
                >
                  <X size={11} />
                </button>
              </div>
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════
              ZONE 3: RIGHT CONTEXTUAL OBSIDIAN 2-TAB STUDIO INSPECTOR
              (Obeys DESIGN.md Dual-World Doctrine: #141a21 Obsidian Darkroom)
             ══════════════════════════════════════════════════════════════════ */}
          {editMode && (
            <div className="absolute top-20 right-3 sm:right-4 z-20 pointer-events-none w-[calc(100vw-1.5rem)] sm:w-80">
              <div className="pointer-events-auto hud-surface rounded-2xl overflow-hidden flex flex-col max-h-[calc(100vh-9.5rem)] text-[#f0f6fc]">
                {/* Persistent 2-Tab Header Switcher */}
                <div className="grid grid-cols-2 gap-1 p-1.5 bg-[#0b0f13]/60 border-b border-[#262f38]">
                  <button
                    type="button"
                    onClick={() => setStudioTab("space")}
                    className={`press-scale flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl text-[11px] font-bold font-['Manrope'] cursor-pointer ${
                      studioTab === "space"
                        ? "bg-[#2270b8] text-white shadow-sm"
                        : "text-[#8b949e] hover:text-[#f0f6fc] hover:bg-white/[0.04]"
                    }`}
                  >
                    <Box size={12.5} />
                    <span>Space &amp; Room</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudioTab("building")}
                    className={`press-scale flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl text-[11px] font-bold font-['Manrope'] cursor-pointer ${
                      studioTab === "building"
                        ? "bg-[#2270b8] text-white shadow-sm"
                        : "text-[#8b949e] hover:text-[#f0f6fc] hover:bg-white/[0.04]"
                    }`}
                  >
                    <Building2 size={12.5} />
                    <span>Building &amp; Roof</span>
                  </button>
                </div>

                {/* Tab 1: Space & Room Inspector */}
                {studioTab === "space" ? (
                  <div className="p-3.5 overflow-y-auto space-y-3.5">
                    {/* Quick Space Selector Dropdown */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[10px] font-bold uppercase tracking-[0.06em] text-[#8b949e] font-['Manrope']">
                          Active Space ({editorRooms.length})
                        </label>
                        {selectedRoom && (
                          <span className="text-[10px] text-[#8b949e] font-['Sora'] tabular-nums">
                            F{selectedRoom.floor || 1}
                          </span>
                        )}
                      </div>
                      <select
                        value={selectedEditorRoomId || ""}
                        onChange={(e) => setSelectedEditorRoomId(e.target.value || null)}
                        className="w-full bg-[#0b0f13] border border-[#262f38] focus:border-[#2270b8] rounded-xl px-2.5 py-1.5 text-[12px] font-semibold text-[#f0f6fc] outline-none cursor-pointer"
                      >
                        <option value="">— Click a 3D volume or choose here —</option>
                        {editorRooms.map((r) => (
                          <option key={r.id} value={r.id}>
                            [F{r.floor || 1}] {r.unit_label || "Untitled"} ({r.element_type || "unit"})
                          </option>
                        ))}
                      </select>
                    </div>

                    {selectedRoom ? (
                      <>
                        {/* Identity & Role */}
                        <div className="border-t border-[#262f38] pt-3 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <input
                              type="text"
                              aria-label="Unit label"
                              className="font-bold text-[#f0f6fc] font-['Sora'] text-[13.5px] bg-[#0b0f13] border border-[#262f38] rounded-xl px-2.5 py-1.5 outline-none focus:border-[#2270b8] flex-1 min-w-0"
                              value={selectedRoom.unit_label}
                              placeholder="e.g. Unit 101, F1 Corridor"
                              onChange={(e) =>
                                setEditorRooms(
                                  editorRooms.map((r) =>
                                    r.id === selectedEditorRoomId
                                      ? { ...r, unit_label: e.target.value }
                                      : r
                                  )
                                )
                              }
                            />
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                title="Rotate 90° (swap width and depth)"
                                aria-label="Rotate 90 degrees"
                                onClick={() => patchRoom(selectedEditorRoomId, rotateRoom90)}
                                className="press-scale text-[#479de9] bg-[#2270b8]/15 hover:bg-[#2270b8]/25 p-2 rounded-xl border border-[#2270b8]/30 cursor-pointer"
                              >
                                <RotateCw size={13.5} />
                              </button>
                              <button
                                type="button"
                                title="Duplicate space (Ctrl+D)"
                                aria-label="Duplicate space"
                                onClick={handleDuplicateRoom}
                                className="press-scale text-[#479de9] bg-[#2270b8]/15 hover:bg-[#2270b8]/25 p-2 rounded-xl border border-[#2270b8]/30 cursor-pointer"
                              >
                                <Copy size={13.5} />
                              </button>
                              <button
                                type="button"
                                title="Delete space (Del)"
                                aria-label="Delete space"
                                onClick={handleDeleteRoom}
                                className="press-scale text-rose-400 bg-rose-500/15 hover:bg-rose-500/25 p-2 rounded-xl border border-rose-500/30 cursor-pointer"
                              >
                                <Trash2 size={13.5} />
                              </button>
                            </div>
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold uppercase tracking-[0.06em] text-[#8b949e] mb-1 font-['Manrope']">
                              Architectural Role
                            </label>
                            <select
                              className="w-full bg-[#0b0f13] border border-[#262f38] rounded-xl px-2.5 py-1.5 text-[12px] font-semibold text-[#f0f6fc] outline-none focus:border-[#2270b8]"
                              value={selectedRoom.element_type || "unit"}
                              onChange={(e) => handleRoleChange(e.target.value)}
                            >
                              <option value="unit">Rentable Room / Unit</option>
                              <option value="lobby">Lobby / Entrance</option>
                              <option value="common_area">Shared Room / Amenity</option>
                              <option value="porch">Porch / Open Terrace</option>
                              <option value="balcony_walkway">Exterior Walk-Up Corridor</option>
                              <option value="hallway">Interior Hallway / Corridor</option>
                              <option value="stairwell">3D Stairwell Core</option>
                              <option value="elevator">Elevator Shaft Core</option>
                            </select>
                          </div>
                        </div>

                        {/* Position & 0.5m Nudge Controls */}
                        <div className="border-t border-[#262f38] pt-3">
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="text-[10px] font-bold uppercase tracking-[0.06em] text-[#8b949e] font-['Manrope']">
                              Coordinates
                            </span>
                            <span className="text-[11px] font-['Sora'] tabular-nums text-[#f0f6fc]/80 font-semibold">
                              X: {Number(selectedRoom.x || 0).toFixed(1)}m · Z: {Number(selectedRoom.z || 0).toFixed(1)}m
                            </span>
                          </div>
                          <div className="flex items-center justify-between bg-[#0b0f13] border border-[#262f38] rounded-xl p-1.5 px-2.5">
                            <span className="text-[11px] text-[#8b949e] font-['Manrope']">
                              0.5m Nudge
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleNudge(-0.5, 0)}
                                title="Nudge Left (-0.5m)"
                                className="press-scale h-7 w-7 rounded-lg bg-[#141a21] hover:bg-[#2270b8] text-[#f0f6fc] border border-[#262f38] flex items-center justify-center cursor-pointer"
                              >
                                <ChevronLeft size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleNudge(0, -0.5)}
                                title="Nudge North (-0.5m)"
                                className="press-scale h-7 w-7 rounded-lg bg-[#141a21] hover:bg-[#2270b8] text-[#f0f6fc] border border-[#262f38] flex items-center justify-center cursor-pointer"
                              >
                                <ChevronUp size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleNudge(0, 0.5)}
                                title="Nudge South (+0.5m)"
                                className="press-scale h-7 w-7 rounded-lg bg-[#141a21] hover:bg-[#2270b8] text-[#f0f6fc] border border-[#262f38] flex items-center justify-center cursor-pointer"
                              >
                                <ChevronDown size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleNudge(0.5, 0)}
                                title="Nudge Right (+0.5m)"
                                className="press-scale h-7 w-7 rounded-lg bg-[#141a21] hover:bg-[#2270b8] text-[#f0f6fc] border border-[#262f38] flex items-center justify-center cursor-pointer"
                              >
                                <ChevronRight size={13} />
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* Floor, Dimensions, Doorway & Facade Style */}
                        <div className="border-t border-[#262f38] pt-3 space-y-2.5">
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold uppercase tracking-[0.06em] text-[#8b949e] mb-1 font-['Manrope']">
                                Floor Level
                              </label>
                              <select
                                className="w-full bg-[#0b0f13] border border-[#262f38] rounded-xl px-2 py-1.5 text-[12px] text-[#f0f6fc] outline-none focus:border-[#2270b8]"
                                value={selectedRoom.floor}
                                onChange={(e) =>
                                  setEditorRooms(
                                    editorRooms.map((r) =>
                                      r.id === selectedEditorRoomId
                                        ? { ...r, floor: parseInt(e.target.value, 10) }
                                        : r
                                    )
                                  )
                                }
                              >
                                {floorChoices.map((f) => (
                                  <option key={f} value={f}>Floor {f}</option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold uppercase tracking-[0.06em] text-[#8b949e] mb-1 font-['Manrope']">
                                Doorway Wall
                              </label>
                              <select
                                className="w-full bg-[#0b0f13] border border-[#262f38] rounded-xl px-2 py-1.5 text-[12px] text-[#f0f6fc] outline-none focus:border-[#2270b8]"
                                value={selectedRoom.door_wall || ""}
                                onChange={(e) =>
                                  setEditorRooms(
                                    editorRooms.map((r) =>
                                      r.id === selectedEditorRoomId
                                        ? { ...r, door_wall: e.target.value || null }
                                        : r
                                    )
                                  )
                                }
                              >
                                <option value="">Auto (Towards Hall)</option>
                                <option value="S">South (Front)</option>
                                <option value="N">North (Back)</option>
                                <option value="E">East (Right)</option>
                                <option value="W">West (Left)</option>
                              </select>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold uppercase tracking-[0.06em] text-[#8b949e] mb-1 font-['Manrope']">
                                Width (m)
                              </label>
                              <NumberField
                                key={selectedEditorRoomId}
                                value={normalizeSpace(selectedRoom).width}
                                min={MIN_SIZE}
                                max={MAX_SIZE}
                                step={0.2}
                                onCommit={(w) => patchRoom(selectedEditorRoomId, (r) => resizeRoom(r, { width: w }))}
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold uppercase tracking-[0.06em] text-[#8b949e] mb-1 font-['Manrope']">
                                Depth (m)
                              </label>
                              <NumberField
                                key={selectedEditorRoomId}
                                value={normalizeSpace(selectedRoom).depth}
                                min={MIN_SIZE}
                                max={MAX_SIZE}
                                step={0.2}
                                onCommit={(d) => patchRoom(selectedEditorRoomId, (r) => resizeRoom(r, { depth: d }))}
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold uppercase tracking-[0.06em] text-[#8b949e] mb-1 font-['Manrope']">
                                Glazing Style
                              </label>
                              <select
                                className="w-full bg-[#0b0f13] border border-[#262f38] rounded-xl px-2 py-1.5 text-[12px] text-[#f0f6fc] outline-none focus:border-[#2270b8]"
                                value={selectedRoom.window_style || "standard"}
                                onChange={(e) =>
                                  setEditorRooms(
                                    editorRooms.map((r) =>
                                      r.id === selectedEditorRoomId
                                        ? { ...r, window_style: e.target.value }
                                        : r
                                    )
                                  )
                                }
                              >
                                <option value="standard">Standard Casement</option>
                                <option value="wide">Floor-to-Ceiling Wide</option>
                                <option value="storefront">Lobby Storefront + Canopy</option>
                                <option value="high">High Transom</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold uppercase tracking-[0.06em] text-[#8b949e] mb-1 font-['Manrope']">
                                Cladding Zone
                              </label>
                              <select
                                className="w-full bg-[#0b0f13] border border-[#262f38] rounded-xl px-2 py-1.5 text-[12px] text-[#f0f6fc] outline-none focus:border-[#2270b8]"
                                value={/brick/.test(selectedRoom.material_type || "") ? "dark_brick" : "stucco"}
                                onChange={(e) =>
                                  setEditorRooms(
                                    editorRooms.map((r) =>
                                      r.id === selectedEditorRoomId
                                        ? { ...r, material_type: e.target.value }
                                        : r
                                    )
                                  )
                                }
                              >
                                <option value="stucco">Primary Facade</option>
                                <option value="dark_brick">Dark Brick Accent Pier</option>
                              </select>
                            </div>
                          </div>
                        </div>

                        {/* Private Balcony Controls */}
                        {(!selectedRoom.element_type || selectedRoom.element_type === "unit") && (
                          <div className="border-t border-[#262f38] pt-3">
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-[10px] font-bold uppercase tracking-[0.06em] text-[#8b949e] font-['Manrope']">
                                Cantilevered Balcony
                              </span>
                              <input
                                type="checkbox"
                                checked={!!selectedRoom.has_balcony}
                                onChange={(e) =>
                                  setEditorRooms(
                                    editorRooms.map((r) =>
                                      r.id === selectedEditorRoomId
                                        ? { ...r, has_balcony: e.target.checked }
                                        : r
                                    )
                                  )
                                }
                                className="h-4 w-4 accent-[#2270b8] rounded cursor-pointer"
                              />
                            </div>
                            {selectedRoom.has_balcony && (
                              <div className="grid grid-cols-2 gap-2 bg-[#0b0f13] border border-[#262f38] rounded-xl p-2.5">
                                <div>
                                  <label className="block text-[10px] font-medium text-[#8b949e] mb-1">
                                    Facade Side
                                  </label>
                                  <select
                                    className="w-full bg-[#141a21] border border-[#262f38] rounded-lg px-2 py-1 text-[11.5px] text-[#f0f6fc] outline-none"
                                    value={selectedRoom.balcony_side || "S"}
                                    onChange={(e) =>
                                      setEditorRooms(
                                        editorRooms.map((r) =>
                                          r.id === selectedEditorRoomId
                                            ? { ...r, balcony_side: e.target.value }
                                            : r
                                        )
                                      )
                                    }
                                  >
                                    <option value="S">Front (South)</option>
                                    <option value="N">Back (North)</option>
                                    <option value="E">Right (East)</option>
                                    <option value="W">Left (West)</option>
                                  </select>
                                </div>
                                <div>
                                  <label className="block text-[10px] font-medium text-[#8b949e] mb-1 font-['Sora'] tabular-nums">
                                    Depth ({selectedRoom.balcony_depth || 1.0}m)
                                  </label>
                                  <input
                                    type="range"
                                    min="0.8"
                                    max="1.8"
                                    step="0.2"
                                    value={selectedRoom.balcony_depth || 1.0}
                                    onChange={(e) =>
                                      setEditorRooms(
                                        editorRooms.map((r) =>
                                          r.id === selectedEditorRoomId
                                            ? { ...r, balcony_depth: parseFloat(e.target.value) }
                                            : r
                                        )
                                      )
                                    }
                                    className="w-full accent-[#479de9] mt-1.5 cursor-pointer"
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="rounded-xl bg-[#0b0f13]/70 border border-[#262f38] p-4 text-center space-y-2">
                        <MousePointer size={18} className="mx-auto text-[#479de9]" />
                        <div className="text-[12px] font-bold text-[#f0f6fc] font-['Sora']">
                          No Space Selected
                        </div>
                        <p className="text-[11px] text-[#8b949e] font-['Manrope'] leading-relaxed">
                          Click any room, hallway, or stairwell in the 3D scene (or choose from the dropdown above) to edit its dimensions, glazing, and balcony.
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  /* Tab 2: Building & Roof Studio */
                  <div className="p-3.5 overflow-y-auto space-y-3.5">
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-[10.5px] font-bold uppercase tracking-[0.06em] text-[#479de9] font-['Manrope']">
                          Whole-Building Envelope
                        </span>
                        <span className="text-[10px] font-semibold text-[#8b949e] font-['Sora']">
                          BIM v3.0
                        </span>
                      </div>
                      <p className="text-[11px] text-[#8b949e] font-['Manrope'] mt-0.5">
                        Configure the overarching roof geometry, facade cladding, and balcony balustrade style.
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 border-t border-[#262f38] pt-3">
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-[0.06em] text-[#8b949e] mb-1 font-['Manrope']">
                          Roof Profile
                        </label>
                        <select
                          className="w-full bg-[#0b0f13] border border-[#262f38] rounded-xl px-2 py-1.5 text-[12px] font-semibold text-[#f0f6fc] outline-none focus:border-[#2270b8]"
                          value={editorArchitecture?.roof_type || "gable"}
                          onChange={(e) => {
                            const newType = e.target.value;
                            setEditorArchitecture((prev) => ({
                              ...(prev || {}),
                              roof_type: newType,
                              roofs: prev?.roofs?.length
                                ? prev.roofs.map((r, idx) => (idx === 0 ? { ...r, type: newType } : r))
                                : null,
                            }));
                          }}
                        >
                          <option value="gable">Pitched Gable</option>
                          <option value="hip">Suburban Hip Roof</option>
                          <option value="shed">Modern Shed (Mono)</option>
                          <option value="flat_parapet">Flat Parapet + Penthouse</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-[0.06em] text-[#8b949e] mb-1 font-['Manrope']">
                          Roof Finish
                        </label>
                        <select
                          className="w-full bg-[#0b0f13] border border-[#262f38] rounded-xl px-2 py-1.5 text-[12px] font-semibold text-[#f0f6fc] outline-none focus:border-[#2270b8]"
                          value={editorArchitecture?.roof_material || "metal_rib"}
                          onChange={(e) => {
                            const newMat = e.target.value;
                            setEditorArchitecture((prev) => ({
                              ...(prev || {}),
                              roof_material: newMat,
                              roofs: prev?.roofs?.length
                                ? prev.roofs.map((r) => ({ ...r, material: newMat }))
                                : null,
                            }));
                          }}
                        >
                          <option value="metal_rib">Ribbed Metal</option>
                          <option value="clay_tile">Terracotta Clay</option>
                          <option value="concrete">Concrete Deck</option>
                          <option value="slate">Charcoal Slate</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 border-t border-[#262f38] pt-3">
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-[0.06em] text-[#8b949e] mb-1 font-['Manrope']">
                          Wall Texture
                        </label>
                        <select
                          className="w-full bg-[#0b0f13] border border-[#262f38] rounded-xl px-2 py-1.5 text-[12px] font-semibold text-[#f0f6fc] outline-none focus:border-[#2270b8]"
                          value={editorArchitecture?.wall_material || "stucco"}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEditorArchitecture((prev) => ({
                              ...(prev || {}),
                              wall_material: val,
                            }));
                          }}
                        >
                          <option value="concrete">Plaster Concrete</option>
                          <option value="stucco">Warm Stucco</option>
                          <option value="brick">Exposed Brick</option>
                          <option value="wood">Timber Cladding</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-[0.06em] text-[#8b949e] mb-1 font-['Manrope']">
                          Balustrade
                        </label>
                        <select
                          className="w-full bg-[#0b0f13] border border-[#262f38] rounded-xl px-2 py-1.5 text-[12px] font-semibold text-[#f0f6fc] outline-none focus:border-[#2270b8]"
                          value={editorArchitecture?.railing_style === "glass" ? "glass" : "steel_grill"}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEditorArchitecture((prev) => ({
                              ...(prev || {}),
                              railing_style: val,
                            }));
                          }}
                        >
                          <option value="glass">Tempered Glass</option>
                          <option value="steel_grill">Architectural Steel</option>
                        </select>
                      </div>
                    </div>

                    <div className="border-t border-[#262f38] pt-3">
                      <label className="block text-[10px] font-bold uppercase tracking-[0.06em] text-[#8b949e] mb-2 font-['Manrope']">
                        Primary Facade Tint
                      </label>
                      <div className="flex items-center gap-2">
                        {[
                          ["#d8dde2", "106 Maple Cool Grey"],
                          ["#e2e8f0", "Cool Plaster"],
                          ["#f3efe6", "Warm Cream"],
                          ["#cbd5e1", "Architectural Slate"],
                          ["#d9ccbc", "Sandstone"],
                        ].map(([hex, label]) => (
                          <button
                            key={hex}
                            type="button"
                            title={label}
                            onClick={() =>
                              setEditorArchitecture((prev) => ({
                                ...(prev || {}),
                                exterior_color: hex,
                              }))
                            }
                            className={`press-scale w-7 h-7 rounded-full border-2 cursor-pointer ${
                              (editorArchitecture?.exterior_color || "#e2e8f0") === hex
                                ? "border-[#479de9] scale-110 shadow-md"
                                : "border-[#262f38] hover:scale-105"
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════
              ZONE 2: BOTTOM SPATIAL COMMAND DOCK
              (Floor Isolator + Camera Presets + Interactive Tenancy Filter Pills / Builder Tools)
             ══════════════════════════════════════════════════════════════════ */}
          <div className="absolute bottom-[max(0.75rem,env(safe-area-inset-bottom,0px))] sm:bottom-4 left-1/2 -translate-x-1/2 z-30 pointer-events-none w-full max-w-[calc(100vw-1.5rem)] flex justify-center">
            <div className="pointer-events-auto flex items-center gap-2 hud-surface rounded-2xl px-2.5 sm:px-3 py-1.5 text-[#f0f6fc] max-w-full overflow-x-auto no-scrollbar">
              {/* Camera Presets */}
              {viewMode === "3d" && (
                <>
                  <div className="flex items-center gap-0.5 rounded-xl bg-[#0b0f13]/70 p-0.5 border border-[#262f38]/80">
                    {[
                      ["isometric", "Iso", <Box size={12.5} key="box" />, "Isometric 3D perspective view"],
                      ["top-down", "Top", <Grid size={12.5} key="grid" />, "Top-down orthographic floorplan angle"],
                      ["front", "Front", <Square size={12.5} key="sq" />, "Front elevation view"],
                    ].map(([preset, label, icon, tip]) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setCameraPreset(preset)}
                        title={tip}
                        className={`press-scale flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold font-['Manrope'] cursor-pointer ${
                          cameraPreset === preset
                            ? "bg-[#2270b8] text-white shadow-sm"
                            : "text-[#8b949e] hover:text-[#f0f6fc] hover:bg-white/[0.06]"
                        }`}
                      >
                        {icon}
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                  <div className="h-5 w-px bg-[#262f38] shrink-0" />

                  {/* Pin Visibility Controls (Auto · All · Off) */}
                  <div className="flex items-center gap-0.5 rounded-xl bg-[#0b0f13]/70 p-0.5 border border-[#262f38]/80">
                    <div className="px-1.5 text-[10px] font-bold uppercase tracking-wider text-[#8b949e] font-['Manrope'] hidden sm:flex items-center gap-1">
                      <Tag size={11} className="text-[#479de9]" />
                      <span>Pins</span>
                    </div>
                    {[
                      ["auto", "Auto", "Show pins on hover, selection, search/filter, or floor isolation"],
                      ["all", "All", "Show all unit pins across building"],
                      ["off", "Off", "Pristine view (labels on hover only)"],
                    ].map(([mode, label, tip]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setPinMode(mode)}
                        title={tip}
                        className={`press-scale px-2 py-1.5 rounded-lg text-[10.5px] font-bold font-['Manrope'] cursor-pointer ${
                          pinMode === mode
                            ? "bg-[#2270b8] text-white shadow-sm"
                            : "text-[#8b949e] hover:text-[#f0f6fc] hover:bg-white/[0.06]"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="h-5 w-px bg-[#262f38] shrink-0" />
                </>
              )}

              {/* Floor Isolator */}
              {floorList.length > 1 && (
                <>
                  <div className="flex items-center gap-0.5 rounded-xl bg-[#0b0f13]/70 p-0.5 border border-[#262f38]/80">
                    {(isPlanView ? floorList : ["All", ...floorList]).map((f) => (
                      <button
                        key={f}
                        type="button"
                        aria-pressed={(isPlanView ? shownPlanFloor : visibleFloor) === f}
                        onClick={() => (isPlanView ? setPlanFloor(f) : setActiveFloor(f))}
                        title={
                          f === "All"
                            ? "View all floors stacked"
                            : isPlanView
                              ? `Show the plan of floor ${f}`
                              : `Isolate Floor ${f} (opens cutaway interior)`
                        }
                        className={`press-scale px-2.5 py-1.5 rounded-lg text-[11px] font-bold font-['Sora'] tabular-nums cursor-pointer ${
                          (isPlanView ? shownPlanFloor : visibleFloor) === f
                            ? "bg-[#2270b8] text-white shadow-sm"
                            : "text-[#8b949e] hover:text-[#f0f6fc] hover:bg-white/[0.06]"
                        }`}
                      >
                        {f === "All" ? "All" : `F${f}`}
                      </button>
                    ))}
                  </div>
                  <div className="h-5 w-px bg-[#262f38] shrink-0" />
                </>
              )}

              {/* Studio Mode: Quick Add Primitives | View Mode: Interactive Status Filter Pills */}
              {editMode ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleAddRoom}
                    title="Add a new rentable room unit"
                    className="press-scale flex items-center gap-1 bg-[#2270b8] hover:bg-[#3186d6] text-white px-2.5 py-1.5 rounded-xl text-[11px] font-bold font-['Manrope'] shadow-sm cursor-pointer whitespace-nowrap"
                  >
                    <Plus size={12.5} /> Room
                  </button>
                  <button
                    type="button"
                    onClick={handleAddHallway}
                    title="Add a corridor or walk-up hallway segment"
                    className="press-scale flex items-center gap-1 bg-[#0b0f13] hover:bg-white/[0.08] border border-[#262f38] text-[#f0f6fc] px-2.5 py-1.5 rounded-xl text-[11px] font-semibold font-['Manrope'] cursor-pointer whitespace-nowrap"
                  >
                    <Plus size={12.5} /> Hallway
                  </button>
                  <button
                    type="button"
                    onClick={handleAddStairwell}
                    title="Add a 3D stairwell core connecting floors"
                    className="press-scale flex items-center gap-1 bg-[#0b0f13] hover:bg-white/[0.08] border border-[#262f38] text-[#f0f6fc] px-2.5 py-1.5 rounded-xl text-[11px] font-semibold font-['Manrope'] cursor-pointer whitespace-nowrap"
                  >
                    <Plus size={12.5} /> Stairs
                  </button>
                  <button
                    type="button"
                    onClick={handleAddLShape}
                    title="Add two connected rooms in an L-shaped wing"
                    className="press-scale flex items-center gap-1 bg-[#0b0f13] hover:bg-white/[0.08] border border-[#262f38] text-[#f0f6fc] px-2.5 py-1.5 rounded-xl text-[11px] font-semibold font-['Manrope'] cursor-pointer whitespace-nowrap"
                  >
                    <CopyPlus size={12.5} /> L-Wing
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyFloorUp}
                    title="Copy every room on the shown floor onto the floor above"
                    className="press-scale flex items-center gap-1 bg-[#0b0f13] hover:bg-white/[0.08] border border-[#262f38] text-[#f0f6fc] px-2.5 py-1.5 rounded-xl text-[11px] font-semibold font-['Manrope'] cursor-pointer whitespace-nowrap"
                  >
                    <Layers size={12.5} /> Copy floor up
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1">
                  {[
                    {
                      key: "occupied",
                      label: "Occupied",
                      dot: "#d98a53",
                      count: statusCounts.occupied,
                      activeClass: "bg-[#d98a53]/20 border-[#d98a53] text-white",
                    },
                    {
                      key: "overdue",
                      label: "Overdue",
                      dot: "#e05c5c",
                      count: statusCounts.overdue,
                      activeClass: "bg-[#e05c5c]/20 border-[#e05c5c] text-white",
                    },
                    {
                      key: "vacant",
                      label: "Vacant",
                      dot: "#6e8592",
                      count: statusCounts.vacant,
                      activeClass: "bg-[#6e8592]/25 border-[#6e8592] text-white",
                    },
                    ...(statusCounts.maintenance > 0
                      ? [
                          {
                            key: "maintenance",
                            label: "Repairs",
                            dot: "#fbbf24",
                            count: statusCounts.maintenance,
                            activeClass: "bg-amber-500/20 border-amber-400 text-amber-200",
                          },
                        ]
                      : []),
                  ].map((item) => {
                    const isActive = statusFilter === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() =>
                          setStatusFilter((prev) => (prev === item.key ? "all" : item.key))
                        }
                        title={
                          isActive
                            ? `Showing only ${item.label} units (click to show all)`
                            : `Filter 3D/2D view to ${item.label} units (${item.count})`
                        }
                        className={`press-scale flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold font-['Manrope'] cursor-pointer whitespace-nowrap ${
                          isActive
                            ? item.activeClass
                            : "bg-transparent border-transparent text-[#8b949e] hover:text-[#f0f6fc] hover:bg-white/[0.05]"
                        }`}
                      >
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ background: item.dot }}
                        />
                        <span>{item.label}</span>
                        <span className="text-[10.5px] font-bold font-['Sora'] tabular-nums opacity-75">
                          {item.count}
                        </span>
                      </button>
                    );
                  })}

                  {statusFilter !== "all" && (
                    <button
                      type="button"
                      onClick={() => setStatusFilter("all")}
                      title="Clear status filter"
                      className="press-scale ml-0.5 px-2 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-[10.5px] font-bold text-[#f0f6fc] cursor-pointer"
                    >
                      Reset
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {viewMode === "2d" && !editMode ? (
            <Blueprint2DView
              units={units}
              tickets={tickets}
              selectedUnitId={selectedUnitId}
              onSelectUnit={onSelectUnit}
              activeFloor={shownPlanFloor}
              searchQuery={searchQuery}
              statusFilter={statusFilter}
              hoveredUnitId={hoveredUnitId}
              onHover={setHoveredUnitId}
              onEnterEditMode={handleEnterEditMode}
              siteContext={siteContext}
              buildingAddress={building?.address || ""}
            />
          ) : (
            <WebGLErrorBoundary onSwitchTo2D={() => setViewMode("2d")}>
              <Canvas
                frameloop="demand"
                shadows={false}
                style={{ background: "#0b0f13", width: "100%", height: "100%" }}
                dpr={perfProfile.dpr}
                performance={{ min: 0.5 }}
                camera={{ position: [11, 9, 13], fov: 38 }}
                gl={{
                  antialias: perfProfile.antialias,
                  powerPreference: "high-performance",
                  preserveDrawingBuffer: false,
                  failIfMajorPerformanceCaveat: false,
                  precision: perfProfile.precision,
                  depth: true,
                  stencil: false,
                }}
                onCreated={({ gl }) => {
                  gl.setClearColor(0x0b0f13, 1);
                  gl.localClippingEnabled = true; // floor isolation on the real building model
                }}
                onPointerMissed={() => {
                  if (editMode) {
                    setSelectedEditorRoomId(null);
                  } else if (onSelectUnit) {
                    onSelectUnit(null);
                  }
                }}
              >
                <color attach="background" args={[0x0b0f13]} />
                <fog attach="fog" args={[0x0b0f13, 45, 110]} />

                <ambientLight intensity={perfProfile.isLowPower ? 1.25 : 1.1} color="#f0f6fc" />
                <hemisphereLight args={["#ffffff", "#243444", perfProfile.isLowPower ? 0.6 : 0.85]} />
                <directionalLight position={[12, 18, 10]} intensity={1.5} color="#fffaf5" />
                {!perfProfile.isLowPower && (
                  <directionalLight position={[-10, 12, -8]} intensity={0.8} color="#8ec5fc" />
                )}

                <Ground onGroundClick={() => {
                  if (editMode) {
                    setSelectedEditorRoomId(null);
                  } else if (onSelectUnit) {
                    onSelectUnit(null);
                  }
                }} />

                <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <ringGeometry args={[0, 16, 32]} />
                  <meshBasicMaterial color="#000000" opacity={0.25} transparent depthWrite={false} />
                </mesh>

                {!editMode ? (
                  <Building
                    building={viewBuilding}
                    units={units}
                    tickets={tickets}
                    selectedUnitId={selectedUnitId}
                    onSelectUnit={onSelectUnit}
                    activeFloor={visibleFloor}
                    searchQuery={searchQuery}
                    statusFilter={statusFilter}
                    pinMode={pinMode}
                    hoveredUnitId={hoveredUnitId}
                    onHover={setHoveredUnitId}
                    isOrbiting={isOrbiting}
                    isLowPower={perfProfile.isLowPower}
                    cutawayMode={cutawayMode}
                    wallFinish={wallDraft || savedWallFinish}
                    facadePhotos={facadePhotos}
                    facadeOpacity={facadeOpacity}
                    autoXRayOnSelect={autoXRayOnSelect}
                    siteContext={siteContext}
                    buildingAddress={building?.address || ""}
                    isEditMode={false}
                    shellMode={shellMode}
                  />
                ) : (
                  <Building
                    building={{
                      ...(building || {}),
                      architecture: studioArchitecture,
                    }}
                    units={studioRooms}
                    tickets={tickets}
                    selectedUnitId={selectedEditorRoomId}
                    onSelectUnit={(u) => setSelectedEditorRoomId(u?.id || null)}
                    activeFloor={visibleFloor}
                    searchQuery=""
                    statusFilter="all"
                    pinMode={pinMode}
                    hoveredUnitId={hoveredUnitId}
                    onHover={setHoveredUnitId}
                    isOrbiting={isOrbiting}
                    isLowPower={perfProfile.isLowPower}
                    cutawayMode={cutawayMode}
                    wallFinish={editorArchitecture?.wall_material}
                    facadePhotos={facadePhotos}
                    facadeOpacity={facadeOpacity}
                    autoXRayOnSelect={false}
                    siteContext={siteContext}
                    buildingAddress={building?.address || ""}
                    isEditMode={true}
                    onRoomDragStart={handleRoomDragStart}
                  />
                )}

                {shellMode && (
                  <ShellErrorBoundary
                    url={shellFileUrl}
                    onError={handleShellError}
                  >
                    <Suspense fallback={null}>
                      <RealBuildingShell
                        url={shellFileUrl}
                        transform={activeShell}
                        opacity={shellMode === "xray" ? 0.22 : 1}
                        clipHeight={shellClipHeight}
                        onStats={handleShellStats}
                      />
                    </Suspense>
                  </ShellErrorBoundary>
                )}

                <CameraController
                  selectedUnit={
                    editMode
                      ? editorRooms.find((u) => u.id === selectedEditorRoomId)
                      : units.find((u) => u.id === selectedUnitId)
                  }
                  isEditMode={editMode}
                  cameraPreset={cameraPreset}
                />

                {editMode && (
                  <RoomDragController
                    apiRef={dragApiRef}
                    onBegin={handleDragBegin}
                    onMove={handleDragMove}
                    onEnd={handleDragEnd}
                  />
                )}

                <OrbitControls
                  makeDefault
                  target={[0, 1.4, 0]}
                  minPolarAngle={0.02}
                  maxPolarAngle={Math.PI / 2 - 0.05}
                  minDistance={3}
                  maxDistance={45}
                  enableDamping
                  dampingFactor={perfProfile.isLowPower ? 0.12 : 0.09}
                  rotateSpeed={perfProfile.isLowPower ? 0.85 : 1.0}
                  touches={{ ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }}
                  screenSpacePanning={false}
                  // While the mouse is over a room in the studio, left-drag moves the room, so
                  // rotate/pan pause (zoom stays on). Touch has no hover and keeps orbiting.
                  enableRotate={!(editMode && (isDraggingRoom || hoveredUnitId))}
                  enablePan={!(editMode && (isDraggingRoom || hoveredUnitId))}
                  onStart={() => setIsOrbiting(true)}
                  onEnd={() => setIsOrbiting(false)}
                />
              </Canvas>
            </WebGLErrorBoundary>
          )}

          {showShellPanel && viewMode === "3d" && !editMode && (
            <RealBuildingPanel
              building={building}
              draft={shellDraft}
              setDraft={setShellDraft}
              stats={shellStats}
              loadError={shellLoadError}
              unitBounds={shellUnitBounds}
              isSaving={savingShell}
              onSave={() => persistShell(shellDraft)}
              onRemove={async () => {
                if (!building?.shell_model) {
                  discardShellUpload();
                  setShellDraft(null);
                  return;
                }
                if (
                  !(await confirmDialog({
                    title: "Remove the building model?",
                    message: "The 3D file is deleted. Your rooms and tenants are not affected.",
                    confirmLabel: "Remove model",
                    tone: "danger",
                  }))
                ) return;
                discardShellUpload();
                persistShell(null);
              }}
              onClose={closeShellPanel}
            />
          )}

          {/* ── Empty State Callout when 0 rooms created in 3D ── */}
          {units.length === 0 && !editMode && viewMode === "3d" && !showSetupCard && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center pointer-events-none p-6 text-center">
              <div className="pointer-events-auto max-w-md rounded-2xl bg-zinc-900 border border-white/10 p-6 shadow-2xl space-y-3">
                <div className="h-12 w-12 mx-auto rounded-2xl bg-[#2270b8]/20 border border-[#2270b8]/30 flex items-center justify-center text-[#479de9]">
                  <Box size={24} />
                </div>
                <h3 className="text-[16px] font-bold text-white font-['Sora']">No Rooms Added Yet</h3>
                <p className="text-[12px] text-zinc-400 font-['Manrope'] leading-relaxed">
                  Start from a multi-story template (with hallways, balconies &amp; stairs), paste a free Agent-drafted Blueprint JSON, or build room-by-room.
                </p>
                <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
                  <button
                    onClick={() => {
                      handleEnterEditMode();
                      setShowBlueprintModal(true);
                    }}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-[#0b3860] hover:bg-[#154e83] border border-[#479de9]/40 text-white text-[12.5px] font-bold font-['Manrope'] transition shadow-lg active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles size={14} className="text-[#479de9]" /> AI Blueprint / Presets
                  </button>
                  <button
                    onClick={handleEnterEditMode}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-[#2270b8] hover:bg-[#3186d6] text-white text-[12.5px] font-bold font-['Manrope'] transition shadow-lg active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus size={15} /> Build Manually
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ── Floating Setup Card ─────────────────────────────────────────── */}
          {showSetupCard && (
            <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#0b0f13]/80 p-4">
              <div className="relative w-[440px] max-w-full rounded-3xl border border-white/10 bg-[#161c22] p-8 shadow-2xl" style={{ boxShadow: '0 32px 64px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.08)' }}>
                <div className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 h-40 w-40 rounded-full bg-[#2270b8] opacity-20 blur-3xl" />

                <div className="mb-1 flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#2270b8]/20 text-[#2270b8]">
                      {setupIsNew ? (
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21h18M3 10h18M5 6l7-3 7 3M4 10v11M20 10v11M8 14v3M12 14v3M16 14v3"/></svg>
                      ) : (
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                      )}
                    </div>
                    <div>
                      <h2 className="text-[18px] font-bold text-white tracking-[-0.02em]">
                        {setupIsNew ? 'New Building' : 'Edit Building Info'}
                      </h2>
                      <p className="text-[12px] text-white/40">
                        {setupIsNew ? 'Set the details, then build in 3D' : 'Update your building name and address'}
                      </p>
                    </div>
                  </div>
                  {!setupIsNew && (
                    <button
                      onClick={handleSetupCancel}
                      className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-white/10 text-white/40 transition hover:border-white/20 hover:text-white"
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    </button>
                  )}
                </div>

                <div className="my-5 h-px bg-white/10" />

                <form onSubmit={handleSetupSave} className="space-y-4">
                  <div>
                    <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-white/50">Building Name *</label>
                    <input
                      autoFocus
                      required
                      className="w-full rounded-xl border border-white/10 bg-white/10 px-4 py-3 text-[14px] text-white placeholder-white/30 outline-none transition focus:border-[#2270b8]/60 focus:bg-white/15"
                      placeholder="e.g. North Tower"
                      value={setupName}
                      onChange={e => setSetupName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-white/50">Address</label>
                    <input
                      className="w-full rounded-xl border border-white/10 bg-white/10 px-4 py-3 text-[14px] text-white placeholder-white/30 outline-none transition focus:border-[#2270b8]/60 focus:bg-white/15"
                      placeholder="e.g. 123 Rizal St., Manila"
                      value={setupAddress}
                      onChange={e => setSetupAddress(e.target.value)}
                    />
                  </div>

                  {setupError && (
                    <p role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] font-semibold text-rose-200">
                      {setupError}
                    </p>
                  )}

                  <div className="pt-2 flex gap-3">
                    <button
                      type="button"
                      onClick={handleSetupCancel}
                      disabled={setupSaving}
                      className="rounded-xl border border-white/10 bg-white/5 px-5 py-3 text-[14px] font-semibold text-white/60 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
                    >
                      {setupIsNew ? '← Go Back' : 'Cancel'}
                    </button>
                    <button
                      type="submit"
                      disabled={setupSaving || !setupName.trim()}
                      className="flex-1 rounded-xl bg-[#2270b8] py-3 text-[14px] font-bold text-white shadow-lg transition hover:bg-[#479de9] active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {setupSaving ? 'Saving…' : setupIsNew ? 'Start Building →' : 'Save Changes'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
