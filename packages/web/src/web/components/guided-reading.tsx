import { useEffect, useRef, useState } from "react";
import { BookOpenText, LoaderCircle, Pause, Play, Square } from "lucide-react";
import type { GuidedState } from "../hooks/use-folio";
import { prepareReading, readingText, wordAt } from "../lib/guided";
import type { PdfDocument } from "../lib/pdf";

type TextState = ReturnType<typeof prepareReading>;
function playbackFrame(session: GuidedState, time: number, text?: TextState | null) {
  return {
    count: session.countdown ? Math.max(0, Math.ceil(-time / 1000)) : 0,
    index: text && time >= 0 ? Math.min(wordAt(text.ends, time), text.ends.length - 1) : -1,
  };
}

export function useGuidedReading({ session, page, total, doc, connected, clock, advance }: {
  session: GuidedState | null; page: number; total: number; doc: PdfDocument | null; connected: boolean;
  clock: () => number; advance: (revision: number) => void;
}) {
  const active = !!session;
  const [loaded, setLoaded] = useState<{ doc: PdfDocument | null; page: number; text: TextState | null } | null>(null);
  const [frame, setFrame] = useState<{ session: GuidedState; count: number; index: number } | null>(null);
  const advanceRef = useRef(advance);
  advanceRef.current = advance;
  const current = active && loaded?.page === page && loaded.doc === doc ? loaded : null;
  const text = current?.text;
  const failed = !!current && !text;

  useEffect(() => {
    if (!active) { setLoaded(null); return; }
    let live = true;
    void readingText(doc, page).then((paragraphs) => {
      if (live) setLoaded({ doc, page, text: prepareReading(paragraphs, !doc) });
    }).catch(() => { if (live) setLoaded({ doc, page, text: null }); });
    if (page < total) void readingText(doc, page + 1).catch(() => {});
    return () => { live = false; };
  }, [active, doc, page, total]);

  useEffect(() => {
    if (!session) return;
    let timer: number | undefined, attempted = -Infinity;
    const tick = () => {
      const now = clock();
      const time = (session.pausedAt ?? now) - session.at;
      const { count, index } = playbackFrame(session, time, text);
      setFrame((old) => old?.session === session && old.count === count && old.index === index ? old : { session, count, index });
      if (session.pausedAt !== null) return;
      const duration = text?.length || (current ? 2300 : Infinity);
      if (connected && time >= duration && now - attempted > 1800) {
        attempted = now;
        advanceRef.current(session.revision);
      }
      timer = window.setTimeout(tick, 46);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [session, text, current, clock, connected]);

  if (!session) return null;
  const { count, index } = frame?.session === session ? frame : playbackFrame(session, (session.pausedAt ?? clock()) - session.at, text);
  return { page, count, index, words: text?.ends.length ?? 0, loading: !current, failed, total };
}

export type GuideView = NonNullable<ReturnType<typeof useGuidedReading>>;

export function GuideLeafNotice({ guide }: { guide: GuideView }) {
  if (!guide.count && !guide.loading && guide.words) return null;
  return <div className="guide-veil"><div className="guide-center">
    {guide.count ? <>
      <span>LA LECTURE COMMENCE DANS</span>
      <output className="guide-count" key={guide.count}>{guide.count <= 3 ? guide.count : "·"}</output>
      <div className="guide-dots" aria-hidden="true">{[1, 2, 3].map((n) => <i key={n} className={n <= guide.count ? "lit" : ""}/>)}</div>
    </> : guide.loading ? <><LoaderCircle className="spin" size={22}/><span>PRÉPARATION DU TEXTE</span></> :
      <><BookOpenText size={23}/><p>{guide.failed ? "Impossible d’extraire le texte de cette page." : "Cette page ne contient pas de texte sélectionnable."}</p><span>{guide.page < guide.total ? "PASSAGE À LA PAGE SUIVANTE" : "DERNIÈRE PAGE"}</span></>}
  </div></div>;
}

export function GuideControls({ guide, paused, connected, busy, notice, stop, togglePause }: {
  guide: GuideView; paused: boolean; connected: boolean; busy: boolean; notice: string; stop: () => void; togglePause: () => void;
}) {
  return <>
    <div className="guide-info">
      <span className="guide-mode"><BookOpenText size={14}/> Lecture guidée</span>
      <span className="guide-page">Page {guide.page} / {guide.total}</span>
      {!connected ? <output className="guide-paused">Reconnexion…</output> : paused && <output className="guide-paused">En pause</output>}
    </div>
    <div className="guide-actions">
      <button className="guide-toggle" type="button" disabled={!connected} aria-disabled={busy || undefined} aria-busy={busy || undefined} onClick={busy ? undefined : togglePause}>{paused ? <Play size={14} fill="currentColor"/> : <Pause size={14}/>} {paused ? "Reprendre" : "Pause"}</button>
      <button className="guide-stop" type="button" disabled={!connected} aria-disabled={busy || undefined} aria-busy={busy || undefined} onClick={busy ? undefined : stop}><Square size={13}/> Arrêter</button>
    </div>
    <div className="guided-progress" aria-hidden="true"><span style={{ width: `${guide.words && guide.index >= 0 ? (guide.index + 1) / guide.words * 100 : 0}%` }}/></div>
    {notice && <output className="guide-error">{notice}</output>}
  </>;
}
