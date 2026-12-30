"use client";
import Link from "next/link";
import Image from "next/image";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { type DevelopmentStyle, previewCard, previewConfig } from "@/lib/development-styles";
import type { StageHandle } from "@/components/studio3d/GarmentStage";
import type { PlateView } from "@/lib/plates";
import { QuoteRequest } from "@/components/hx/QuoteRequest";
import { currency, round2 } from "@/lib/pricing";
import { RunPrice } from "@/components/hx/RunPrice";
import { offerTiers, volumeUnit } from "@/lib/shop-offers";
import css from "./viewer.module.css";

const Stage = dynamic(() => import("@/components/studio3d/GarmentStage"), { ssr:false });
export default function SampleViewer({style,initial,initialQuantity,initialSide,today}:{
  style:DevelopmentStyle; initial:number; initialQuantity?:number; initialSide:PlateView; today:string;
}) {
  const [qty, setQty] = useState(initialQuantity ?? 50);
  const tiers = initialQuantity ? offerTiers(style.slug) : undefined;
  const config = useMemo(()=>previewConfig(style),[style]);
  const ref = useRef<StageHandle>(null);
  const [colour,setColour] = useState(initial);
  const [side,setSide] = useState<PlateView>(initialSide);
  const [ready,setReady] = useState(false);
  // Avoid mounting the WebGL stage on machines that cannot create a context.
  // Swatches and the two pre-rendered angles remain usable without it.
  const [interactive,setInteractive] = useState(false);
  useEffect(() => {
    try {
      const context = document.createElement("canvas").getContext("webgl2");
      if (!context) return;
      context.getExtension("WEBGL_lose_context")?.loseContext();
      setInteractive(true);
    } catch { /* The prerendered plates are already visible. */ }
  }, []);
  const [error,setError] = useState("");
  const card = previewCard(style), chosen = card.colours[colour];
  async function download() {
    try {
      setError("");
      const blob = await ref.current?.exportPng();
      if (!blob) return;
      const a=document.createElement("a");
      a.href=URL.createObjectURL(blob);
      a.download=style.code+"-"+chosen.label+"-"+side+".png";
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),2000);
    } catch { setError("Reset to the front or back view and try again."); }
  }
  return <main className={css.layout}>
    <section className={css.viewer} aria-label="Style preview">
      <div className={css.bar}><span>{chosen.label}{ready?" · Drag to turn":""}</span><Link href="/shop">All styles</Link></div>
      <div className={css.stage} data-sample={style.fabric} data-side={side}>
        {!ready && <Image className={css.plate} src={chosen[side]} alt={style.name+" / "+side} width={1440} height={1550} priority unoptimized/>}
        {interactive && <Stage config={config} placements={[]} view={side} hex={chosen.hex} handleRef={ref} label={style.name+", "+chosen.label}
          onReady={()=>setReady(true)} onError={()=>{setReady(false);setInteractive(false)}} onFacing={setSide}/>}
      </div>
      <div className={css.bar}>
        {(["front","back"] as const).map(v=><button key={v} aria-pressed={side===v} onClick={()=>{setSide(v);ref.current?.fit(v)}}>{v}</button>)}
        {ready && <><button aria-label="Zoom in" className={css.zoom} onClick={()=>ref.current?.zoom(.75)}>+</button>
        <button aria-label="Zoom out" className={css.zoom} onClick={()=>ref.current?.zoom(1.35)}>−</button>
        <button onClick={download}>Download</button></>}
      </div>
    </section>
    <section className={css.info}>
      <div>Style {style.code}{!tiers && " / " + style.fit}</div><h1>{style.name}</h1>
      {tiers && <RunPrice tiers={tiers} unit={volumeUnit(tiers,qty)} today={today} quantity={qty} onChange={setQty} />}
      <p>{style.description}</p>
      <h2>Colour</h2>
      <div className={css.swatches}>{card.colours.map((v,i)=>
        <button key={v.hex} aria-pressed={colour===i} onClick={()=>setColour(i)}><i style={{background:v.hex}}/>{v.label}</button>)}</div>
      {tiers && <QuoteRequest from={style.slug} selection={qty + "-" + chosen.label}
        summary={[style.name, chosen.label, qty + " pieces", "One standard decoration",
          currency(round2(qty * volumeUnit(tiers,qty))) + " before tax"].join(", ")} />}
      {ready && <><h2>Details</h2><div className={css.bar}>{style.details.map(d=>
        <button key={d.label} onClick={()=>ref.current?.inspect(d)}>{d.label}</button>)}</div></>}
      {error && <p role="alert">{error}</p>}
      {!tiers && <p className={css.status}>Development sample / Preview only</p>}
    </section>
  </main>;
}
