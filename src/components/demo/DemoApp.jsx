"use client";
import { useState } from "react";
import AppShell from "@/components/AppShell";
import DemoBar from "@/components/demo/DemoBar";
import { loadSampleData, resetSampleData } from "@/lib/demo/memoryFirestore";
import { buildSampleData } from "@/lib/demo/seed";

// Before anything renders, so the first screen already finds its records
loadSampleData(buildSampleData);

/** The whole product on sample data: no login, and nothing leaves this browser. */
export default function DemoApp() {
  const [run, setRun] = useState(0);
  const [turnedModel, setTurnedModel] = useState(false);

  const handleReset = () => {
    resetSampleData();
    setTurnedModel(false);
    // A new key also closes open screens, so the visitor really starts over
    setRun((n) => n + 1);
  };

  return (
    <div className="demo-frame">
      <DemoBar key={`bar-${run}`} turnedModel={turnedModel} onReset={handleReset} />
      <div
        className="demo-frame-app"
        onPointerDown={(e) => { if (e.target.tagName === "CANVAS") setTurnedModel(true); }}
      >
        <AppShell key={run} demo />
      </div>
    </div>
  );
}
