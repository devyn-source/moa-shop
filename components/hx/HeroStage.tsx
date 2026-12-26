"use client";
// The home page opens on the product itself: a garment on the real 3D stage, turning slowly
// until someone takes hold of it. The mockup shows first, so the page never waits on 3D.
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { developments, previewConfig } from "@/lib/development-styles";
import { studioStyle } from "@/lib/studio3d";
import type { StyleCard } from "@/lib/style-cards";

const GarmentStage = dynamic(() => import("@/components/studio3d/GarmentStage"), { ssr: false });

export function HeroStage({ styles, first, children }: { styles: StyleCard[]; first: string; children: React.ReactNode }) {
  const [slug, setSlug] = useState(first);
  const style = styles.find((s) => s.slug === slug) ?? styles[0];
  const [colour, setColour] = useState(style.lead);
  const [live, setLive] = useState(false), [ready, setReady] = useState(false), [failed, setFailed] = useState(false), [seen, setSeen] = useState(true);
  const box = useRef<HTMLElement>(null);
  useEffect(() => { // 3D starts after the first paint
    const t = setTimeout(() => setLive(true), 200);
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting)); if (box.current) io.observe(box.current);
    return () => { clearTimeout(t); io.disconnect(); };
  }, []);
  const config = style.preview ? previewConfig(developments.find(d=>d.slug===style.slug)!) : studioStyle(style.slug), c = style.colours[colour] ?? style.colours[0];
  const [chosen, setChosen] = useState(false);
  const poster = c?.front ?? style.front;
  const pick = (s: StyleCard) => { if (s.slug === slug) return; setReady(false); setFailed(false); setSlug(s.slug); setChosen(false); setColour(s.lead); };
  return (
    <section className="hs" ref={box}>
      <h1 className="hs-word">MOA Shop</h1>
      <div className={`hs-stage${ready ? " is-ready" : ""}`}>
        {poster ? <Image key={style.slug} className="hs-poster" src={poster} alt={`${style.name}, ${c?.label}`} width={1200} height={1500} sizes="(max-width: 760px) 92vw, 60vw" priority /> : null}
        {live && config && !failed ? (
          <div className="hs-live">
            <GarmentStage key={style.slug} config={config} hex={c.hex} heather={/heather/i.test(c.label)} placements={[]} view="front" editable={false} spin={seen} onReady={() => setReady(true)} onError={() => { setFailed(true); setReady(false); }} label={`${style.name}, ${c.label}`} />
          </div>
        ) : null}
      </div>
      <div className="hs-copy">{children}</div>
      <div className="hs-pick">
        <span aria-live="polite" className="hs-current">{style.name} / {c?.label}</span>
        <div className="hs-colours" role="group" aria-label={`${style.name} colours`}>
          {ready || c?.front ? style.colours.map((v, i) => (
            <button key={v.label} type="button" aria-pressed={i === colour} aria-label={v.label} title={v.label} onClick={() => { setChosen(true); setColour(i); }}><i style={{ background: v.hex }} /></button>
          )) : null}
        </div>
        <ul className="hs-styles" aria-label="Styles">
          {styles.map((s) => <li key={s.slug}><button type="button" aria-pressed={s.slug === slug} onClick={() => pick(s)}>{s.name}</button></li>)}
        </ul>
        <Link className="hs-design" prefetch={false} href={chosen || style.preview ? c.href : `/p/${style.slug}`}>{style.preview ? "View in 3D" : "Design this style"}</Link>
      </div>
    </section>
  );
}
