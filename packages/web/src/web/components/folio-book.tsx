import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";
import { CHAPTERS, SAMPLE_PAGES } from "../lib/sample";
import type { PdfDocument } from "../lib/pdf";
import { GuideLeafNotice, type GuideView } from "./guided-reading";
import { PdfWordHighlight } from "./pdf-word-highlight";

export function Ornament({ className = "" }: { className?: string }) {
  return <span className={`ornament ${className}`} aria-hidden="true"><i/><svg width="29" height="12" viewBox="0 0 29 12" fill="none"><path d="M1 6h27M14.5 1l4 5-4 5-4-5 4-5ZM7 4l2 2-2 2-2-2 2-2ZM22 4l2 2-2 2-2-2 2-2Z" stroke="currentColor" strokeWidth=".8"/></svg><i/></span>;
}

function PdfCanvas({ doc, page, guide }: { doc: PdfDocument; page: number; guide?: GuideView }) {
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
  return <div className="pdf-image">{state === "loading" && <LoaderCircle className="spin" aria-label="Rendering page"/>}{state === "error" && <span>Couldn’t render page {page}.</span>}<canvas ref={canvas} aria-label={`PDF page ${page}`} style={{ visibility: state === "done" ? "visible" : "hidden" }}/>{guide && state === "done" && <PdfWordHighlight doc={doc} page={page} index={guide.index} canvas={canvas}/>}</div>;
}

function Words({ text, index, offset }: { text: string; index: number; offset: number }) {
  const parts = text.split(/_([^_]+)_/g);
  const token = index >= offset ? Array.from(parts.join("").matchAll(/\S+/g))[index - offset] : undefined;
  if (!token) return <>{parts.map((part, i) => i % 2 ? <em key={i}>{part}</em> : part)}</>;
  let cursor = 0;
  const runs = parts.map((value, i) => ({ value, start: cursor, end: cursor += value.length, italic: i % 2 }));
  const slice = (start: number, end: number) => runs.map((r, i) => {
    if (r.end <= start || r.start >= end) return null;
    const value = r.value.slice(Math.max(0, start - r.start), end - r.start);
    return r.italic ? <em key={i}>{value}</em> : value;
  });
  const end = token.index + token[0].length;
  return <>{slice(0, token.index)}<mark className="story-word-mark" data-word-index={index}>{slice(token.index, end)}</mark>{slice(end, cursor)}</>;
}

function Leaf({ page, side, doc, total, guide }: { page: number; side: "left" | "right"; doc: PdfDocument | null; total: number; guide?: GuideView }) {
  const chapter = CHAPTERS.find((c) => c.page === page);
  const story = useRef<HTMLElement>(null);
  let offset = 0;
  useLayoutEffect(() => {
    const area = story.current, word = area?.querySelector("mark");
    if (!area || !word) return;
    const bounds = area.getBoundingClientRect(), target = word.getBoundingClientRect();
    const scale = bounds.height / area.offsetHeight || 1;
    if (target.bottom > bounds.bottom - 8 || target.top < bounds.top) {
      area.scrollTo({ top: area.scrollTop + (target.top - bounds.top) / scale - area.clientHeight * .3,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    }
  }, [page, guide?.index]);
  return <section className={`leaf ${side} ${doc ? "pdf-leaf" : "story-leaf"}`} aria-label={page <= total ? `Page ${page}` : "Blank page"}>
    {page <= total && (doc ? <PdfCanvas key={page} doc={doc} page={page} guide={guide}/> : <>
      <div className="running-head">{side === "left" ? "ALICE’S ADVENTURES IN WONDERLAND" : page < 13 ? "DOWN THE RABBIT-HOLE" : "THE POOL OF TEARS"}</div>
      <section key={page} ref={story} className={`story ${chapter ? "chapter-start" : ""} ${page === 1 ? "opening-story" : ""}`} aria-label={`Text on page ${page}`}>
        {chapter && <div className="chapter-title"><span>CHAPTER {chapter.number}</span><h2>{chapter.title}</h2><Ornament/></div>}
        {SAMPLE_PAGES[page-1]?.map((text, i) => {
          const start = offset;
          if (guide && guide.index >= 0) offset += text.replace(/_/g, "").match(/\S+/g)?.length ?? 0;
          return <p key={i} className={chapter && i === 0 ? "drop-cap" : ""}><Words text={text} index={guide && guide.index < offset ? guide.index : -1} offset={start}/></p>;
        })}
        {page === 1 && <img className="engraving alice" src="/images/alice.jpg" alt="Alice notices the White Rabbit, illustration by John Tenniel" draggable={false}/>}
        {page === 2 && <img className="engraving rabbit" src="/images/rabbit.jpg" alt="The White Rabbit checking his pocket watch, illustration by John Tenniel" draggable={false}/>}
      </section>
    </>)}
    {page <= total && <div className="leaf-number">{page}</div>}
    {guide && <GuideLeafNotice guide={guide}/>}
  </section>;
}

export type Flip = { from: number; to: number; id: number };
export function FolioBook({ page, flip, doc, total, single, previous, next, onPrev, onNext, guide }: { guide: GuideView | null; page: number; flip: Flip | null; doc: PdfDocument | null; total: number; single: boolean; previous: boolean; next: boolean; onPrev: () => void; onNext: () => void }) {
  const forward = !!flip && flip.to > flip.from;
  const leftOld = flip && forward && !single ? flip.from : page;
  const rightOld = flip && !forward ? flip.from + 1 : page + 1;
  const onLeaf = (leaf: number) => guide?.page === leaf ? guide : undefined;
  const touch = useRef<{x: number;y: number} | null>(null);
  return <div className="book-stage">
    <button className="page-arrow previous" onClick={onPrev} disabled={!previous} aria-label="Previous page"><ChevronLeft size={22}/></button>
    <div className={`book ${single ? "single" : ""} ${guide ? "book-guided" : ""}`} onTouchStart={(e) => { const t = e.touches[0]; if (t) touch.current = {x:t.clientX,y:t.clientY}; }} onTouchEnd={(e) => { const t = e.changedTouches[0]; const s=touch.current; touch.current=null; if (!s || !t || Math.abs(t.clientY-s.y) > 45) return; if (t.clientX-s.x > 55 && previous) onPrev(); if (s.x-t.clientX > 55 && next) onNext(); }}>
      <div className="ribbon" aria-hidden="true"/>
      <div className="book-spread">
        <Leaf page={leftOld} doc={doc} total={total} side="left" guide={onLeaf(leftOld)}/>
        {!single && <Leaf page={rightOld} doc={doc} total={total} side="right" guide={onLeaf(rightOld)}/>}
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
