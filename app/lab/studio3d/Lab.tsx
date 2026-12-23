"use client";
// /lab/studio3d?s=heavyweight-tee&c=2D2C2F&view=back&m=embroidery&w=10&v=7.5&cf=0&edit=1&zoom=.5
import dynamic from "next/dynamic";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { studioStyle } from "@/lib/studio3d";
import { presetsFor } from "@/lib/presets";
import type { StageHandle } from "@/components/studio3d/GarmentStage";
import type { DecorationMethod, PlatePlacement, PlateView } from "@/lib/plates";
const Stage = dynamic(() => import("@/components/studio3d/GarmentStage"), { ssr: false });
export default function Lab() {
  const [q, setQ] = useState<URLSearchParams | null>(null); const [p, setP] = useState<PlatePlacement[]>([]); const h = useRef<StageHandle>(null); const [ready, setReady] = useState(false);
  useEffect(() => {
    const x = new URLSearchParams(location.search), s = x.get("s") ?? "heavyweight-tee", view = (x.get("view") ?? "front") as PlateView, pr = presetsFor(s, "tee").find((r) => (x.get("p") ? r.id === x.get("p") : r.view === view));
    if (process.env.NODE_ENV === "development" && x.get("sample") === "1") {
      const options = presetsFor(s,"tee");
      const sample = [options.find(p => p.view === "front"),options.find(p => p.view === "back" && p.widthIn >= 10)];
      setP(sample.flatMap(p => p ? [{id:p.id,artUrl:"/brand/logos/moa-logo.png",piece:p.view === "front" ? 1 : 2,
        widthIn:p.widthIn,belowHpsIn:p.belowHpsIn,fromCfIn:p.fromCfIn,method:x.get("m") as DecorationMethod}] : []));
    } else if (x.get("art") !== "0" && pr) setP([{ id: pr.id, artUrl: x.get("art") ?? "/brand/logos/moa-logo.png", piece: pr.view === "back" ? 2 : 1, widthIn: +(x.get("w") ?? pr.widthIn), belowHpsIn: +(x.get("v") ?? pr.belowHpsIn), fromCfIn: +(x.get("cf") ?? pr.fromCfIn), method: (x.get("m") ?? "screen_print") as DecorationMethod }]);
    setQ(x);
  }, []);
  useEffect(() => { if (ready && q?.get("zoom")) h.current?.zoom(+q.get("zoom")!); }, [ready, q]);
  // Local build tool for colour-matched catalogue and tech pack stills.
  useEffect(() => {
    if (process.env.NODE_ENV !== "development" || !ready || (q?.get("art") !== "0" && q?.get("sample") !== "1")) return;
    const w = window as Window & { captureStudio?: StageHandle["snapshot"] };
    w.captureStudio = (side) => h.current!.snapshot(side);
    return () => { delete w.captureStudio; };
  }, [ready, q]);
  if (!q) return null;
  return createPortal(<div className="pdpx-canvas" data-ready={ready} data-p={JSON.stringify(p)} style={{ position: "fixed", inset: 0, zIndex: 9999, width: "100vw", height: "100vh", aspectRatio: "auto", borderRadius: 0, animation: "none" }}>
    <Stage config={{ ...studioStyle(q.get("s") ?? "heavyweight-tee")!, ...(q.get("raw") ? { model: `/studio3d/models/${q.get("s")}.raw.glb` } : {}) }} hex={`#${q.get("c") ?? "D6D1C0"}`} heather={q.get("h") === "1"} placements={p} view={(q.get("view") ?? "front") as PlateView} editable={q.get("edit") === "1"} selectedId={p[0]?.id} onChange={setP} onReady={() => setReady(true)} handleRef={h} />
  </div>, document.body);
}
