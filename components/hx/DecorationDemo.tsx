"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { StageHandle } from "@/components/studio3d/GarmentStage";
import { STUDIO_3D } from "@/lib/studio3d";
import { presetsFor } from "@/lib/presets";
import type { DecorationMethod, PlatePlacement } from "@/lib/plates";

const Stage = dynamic(() => import("@/components/studio3d/GarmentStage"), { ssr: false });
const slug = "heavyweight-hoodie";
const chest = presetsFor(slug, "hoodie").find(p => p.id === "left-chest")!;

export function DecorationDemo({ hex, poster, methods }: {
  hex: string; poster?: string; methods: { id: DecorationMethod; label: string }[];
}) {
  const root = useRef<HTMLElement>(null);
  const stage = useRef<StageHandle>(null);
  const [near, mount] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [method, select] = useState(methods[0].id);
  const [detail, setDetail] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { mount(true); io.disconnect(); }
    }, {rootMargin:"360px"});
    io.observe(root.current!);
    return () => io.disconnect();
  }, []);
  const placement: PlatePlacement = {
    id: chest.id, method, artUrl: "/brand/logos/moa-logo.png", piece: 1,
    widthIn: chest.widthIn, belowHpsIn: chest.belowHpsIn, fromCfIn: chest.fromCfIn,
  };

  return <section className="hx-row hx-inches" ref={root}>
    <div className="hx-head" data-reveal>
      <h2 className="hx-h2">On the cloth</h2>
      <p className="hx-body">The mark is {chest.widthIn} inches wide on the left chest. Its top edge sits {chest.belowHpsIn} inches below the high point of the shoulder.</p>
      {!failed && <div className="demo-choices" role="group" aria-label="Compare decoration">
        {methods.map(m => <button key={m.id} type="button" aria-pressed={m.id === method}
          onClick={() => {
            select(m.id);
            stage.current?.inspectArt("front");
            setDetail(true);
            if (window.innerWidth <= 760) root.current?.querySelector(".demo-choices")?.scrollIntoView({block:"start"});
          }} disabled={!ready}>{m.label}</button>)}
      </div>}
      <Link className="hx-btn" href={`/p/${slug}?colour=${hex.slice(1)}`}>Design a hoodie</Link>
    </div>
    <div className="demo-frame">
      {(!ready || failed) && poster && <Image src={poster} alt="Heavyweight hoodie" fill sizes="(max-width:760px) 90vw, 50vw" />}
      {near && !failed && <Stage config={STUDIO_3D[slug]} hex={hex} placements={[placement]} view="front"
        label="Heavyweight hoodie with MOA chest artwork" handleRef={stage} expanded
        onReady={() => setReady(true)} onError={() => setFailed(true)} onDetail={setDetail} />}
      {ready && !failed && <button type="button" className="demo-zoom"
        onClick={() => detail ? stage.current?.fit("front") : stage.current?.inspectArt("front")}>
        {detail ? "Full hoodie" : "See artwork up close"}
      </button>}
    </div>
  </section>;
}
