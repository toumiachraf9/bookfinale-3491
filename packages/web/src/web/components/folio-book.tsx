import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";
import { CHAPTERS, SAMPLE_PAGES } from "../lib/sample";
import type { PdfDocument } from "../lib/pdf";

export function Ornament({ className = "" }: { className?: string }) {
  return <span className={`ornament ${className}`} aria-hidden="true"><i/><svg width="29" height="12" viewBox="0 0 29 12" fill="none"><path d="M1 6h27M14.5 1l4 5-4 5-4-5 4-5ZM7 4l2 2-2 2-2-2 2-2ZM22 4l2 2-2 2-2-2 2-2Z" stroke="currentColor" strokeWidth=".8"/></svg><i/></span>;
}

function PdfCanvas({ doc, page }: { doc: PdfDocument; page: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"loading" | "done" | "error">("loading");
  useEffect(() => {
    let alive = true;
    let cancel: (() => void) | undefined;
    const el = canvas.current!;
    setState("loading");
    void doc.getPage(page).then((pdfPage) => {
      if (!alive) return;
      const view = pdfPage.getViewport({ scale: 1 });
      const viewport = pdfPage.getViewport({ scale: Math.min(2400 / Math.max(view.width, view.height), 2.5) });
      el.width = Math.ceil(viewport.width); el.height = Math.ceil(viewport.height);
      const task = pdfPage.render({ canvas: el, viewport });
      cancel = () => task.cancel();
      return task.promise.then(() => { if (alive) setState("done"); });
    }).catch(() => { if (alive) setState("error"); });
    return () => { alive = false; cancel?.(); };
  }, [doc, page]);
  return <div className="pdf-image">{state === "loading" && <LoaderCircle className="spin" aria-label="Rendering page"/>}{state === "error" && <span>Couldn’t render page {page}.</span>}<canvas ref={canvas} aria-label={`PDF page ${page}`} style={{ visibility: state === "done" ? "visible" : "hidden" }}/></div>;
}

function Words({ text }: { text: string }) {
  return <>{text.split(/_([^_]+)_/g).map((part, i) => i % 2 ? <em key={i}>{part}</em> : part)}</>;
}

function Leaf({ page, side, doc, total }: { page: number; side: "left" | "right"; doc: PdfDocument | null; total: number }) {
  const chapter = CHAPTERS.find((c) => c.page === page);
  return <section className={`leaf ${side} ${doc ? "pdf-leaf" : "story-leaf"}`} aria-label={page <= total ? `Page ${page}` : "Blank page"}>
    {page <= total && (doc ? <PdfCanvas key={page} doc={doc} page={page}/> : <>
      <div className="running-head">{side === "left" ? "ALICE’S ADVENTURES IN WONDERLAND" : page < 13 ? "DOWN THE RABBIT-HOLE" : "THE POOL OF TEARS"}</div>
      <section key={page} className={`story ${chapter ? "chapter-start" : ""} ${page === 1 ? "opening-story" : ""}`} aria-label={`Text on page ${page}`}>
        {chapter && <div className="chapter-title"><span>CHAPTER {chapter.number}</span><h2>{chapter.title}</h2><Ornament/></div>}
        {SAMPLE_PAGES[page-1]?.map((text, i) => <p key={i} className={chapter && i === 0 ? "drop-cap" : ""}><Words text={text}/></p>)}
        {page === 1 && <img className="engraving alice" src="/images/alice.jpg" alt="Alice notices the White Rabbit, illustration by John Tenniel" draggable={false}/>}
        {page === 2 && <img className="engraving rabbit" src="/images/rabbit.jpg" alt="The White Rabbit checking his pocket watch, illustration by John Tenniel" draggable={false}/>}
      </section>
    </>)}
    {page <= total && <div className="leaf-number">{page}</div>}
  </section>;
}

export type Flip = { from: number; to: number; id: number };
export function FolioBook({ page, flip, doc, total, single, previous, next, onPrev, onNext }: { page: number; flip: Flip | null; doc: PdfDocument | null; total: number; single: boolean; previous: boolean; next: boolean; onPrev: () => void; onNext: () => void }) {
  const forward = !!flip && flip.to > flip.from;
  const leftOld = flip && forward && !single ? flip.from : page;
  const rightOld = flip && !forward ? flip.from + 1 : page + 1;
  const touch = useRef<{x: number;y: number} | null>(null);
  return <div className="book-stage">
    <button className="page-arrow previous" onClick={onPrev} disabled={!previous} aria-label="Previous page"><ChevronLeft size={22}/></button>
    <div className={`book ${single ? "single" : ""}`} onTouchStart={(e) => { const t = e.touches[0]; if (t) touch.current = {x:t.clientX,y:t.clientY}; }} onTouchEnd={(e) => { const t = e.changedTouches[0]; const s=touch.current; touch.current=null; if (!s || !t || Math.abs(t.clientY-s.y) > 45) return; if (t.clientX-s.x > 55 && previous) onPrev(); if (s.x-t.clientX > 55 && next) onNext(); }}>
      <div className="ribbon" aria-hidden="true"/>
      <div className="book-spread">
        <Leaf page={leftOld} doc={doc} total={total} side="left"/>
        {!single && <Leaf page={rightOld} doc={doc} total={total} side="right"/>}
      </div>
      {!single && <div className="gutter" aria-hidden="true"/>}
      {flip && !single && <div className={`turning-leaf ${forward ? "turn-next" : "turn-prev"}`} key={flip.id} aria-hidden="true" inert>
        <div className="turn-front"><Leaf page={forward ? flip.from + 1 : flip.from} side={forward ? "right" : "left"} doc={doc} total={total}/></div>
        <div className="turn-back"><Leaf page={forward ? flip.to : flip.to + 1} side={forward ? "left" : "right"} doc={doc} total={total}/></div>
      </div>}
      {flip && single && <div className={`single-turn ${forward ? "turn-next" : "turn-prev"}`} key={flip.id} aria-hidden="true" inert><Leaf page={flip.from} side="left" doc={doc} total={total}/></div>}
      <button className="paper-corner corner-left" tabIndex={-1} aria-hidden="true" disabled={!previous} onClick={onPrev}/>
      <button className="paper-corner corner-right" tabIndex={-1} aria-hidden="true" disabled={!next} onClick={onNext}/>
    </div>
    <button className="page-arrow next" onClick={onNext} disabled={!next} aria-label="Next page"><ChevronRight size={22}/></button>
  </div>;
}
