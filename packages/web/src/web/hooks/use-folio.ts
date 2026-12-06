import { useCallback, useEffect, useRef, useState } from "react";
import type { Flip } from "../components/folio-book";
import { client } from "../lib/api";
import { readingText } from "../lib/guided";
import { openPdf, type PdfDocument } from "../lib/pdf";
import { SAMPLE_PAGES, SAMPLE_TITLE } from "../lib/sample";

export type GuidedState = { at: number; pausedAt: number | null; countdown: boolean; revision: number };
type Book = { title: string; doc: PdfDocument | null; total: number; file?: File; id: string | null };
const sample: Book = { title: SAMPLE_TITLE, doc: null, total: SAMPLE_PAGES.length, id: null };
const message = (error: unknown, fallback: string) => error instanceof Error && error.message && !/failed to fetch|internal server error/i.test(error.message) ? error.message : fallback;

export function useFolio(single: boolean) {
  const [room, setRoom] = useState(() => new URLSearchParams(location.search).get("room"));
  const [book, setBook] = useState<Book>(sample);
  const [page, setPage] = useState(1);
  const [guided, setGuided] = useState<GuidedState | null>(null);
  const [guideBusy, setGuideBusy] = useState(false);
  const guideRef = useRef<GuidedState | null>(null), clockOffset = useRef(0), clockLatency = useRef(Infinity);
  const [flip, setFlip] = useState<Flip | null>(null);
  const [active, setActive] = useState(1);
  const [status, setStatus] = useState<"solo" | "connecting" | "synced" | "offline" | "missing">(room ? "connecting" : "solo");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [reader] = useState(() => crypto.randomUUID());
  const pageRef = useRef(1), sequence = useRef(0), turnTimer = useRef<number | undefined>(undefined);
  const revision = useRef(-1), bookRef = useRef(book), lock = useRef(false), busyRef = useRef(false);
  const mode = useRef(single);
  mode.current = single;

  const guidedClock = useCallback(() => Date.now() + clockOffset.current, []);
  const applyGuide = useCallback((state: GuidedState | null) => { guideRef.current = state; setGuided(state); }, []);
  const syncClock = useCallback((serverNow: number, sent: number) => {
    const received = Date.now(), latency = received - sent;
    if (latency <= clockLatency.current + 75) {
      clockLatency.current = Math.min(clockLatency.current, latency);
      clockOffset.current = serverNow + latency / 2 - received;
    }
  }, []);
  const showPage = useCallback((target: number, animate: boolean) => {
    const next = Math.max(1, Math.min(target, bookRef.current.total));
    const from = pageRef.current;
    if (from === next && animate) return;
    window.clearTimeout(turnTimer.current);
    const before = mode.current ? from : from - (from + 1) % 2;
    const after = mode.current ? next : next - (next + 1) % 2;
    if (animate && before !== after && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setFlip({ from: before, to: after, id: ++sequence.current });
      turnTimer.current = window.setTimeout(() => setFlip(null), 690);
    } else setFlip(null);
    pageRef.current = next;
    setPage(next);
  }, []);

  const swap = useCallback((next: Book, at: number) => {
    const old = bookRef.current.doc;
    bookRef.current = next;
    setBook(next);
    showPage(at, false);
    if (old && old !== next.doc) void old.destroy().catch(() => {});
  }, [showPage]);

  useEffect(() => { setFlip(null); }, [single]);
  useEffect(() => { if (!notice) return; const timeout = window.setTimeout(() => setNotice(""), 6500); return () => clearTimeout(timeout); }, [notice]);
  useEffect(() => {
    if (!room) return;
    let closed = false, pending = false, missing = false;
    const sync = async () => {
      if (closed || pending || missing || busyRef.current || lock.current) return;
      pending = true;
      try {
        const sent = Date.now();
        const state = await client.room.sync({ room, reader });
        if (closed || busyRef.current || lock.current) return;
        syncClock(state.serverNow, sent);
        setActive(state.active);
        if (state.revision > revision.current) {
          if (state.book !== bookRef.current.id) {
            if (state.book) {
              const { url } = await client.room.open({ room, book: state.book });
              const doc = await openPdf(url);
              if (closed || busyRef.current || lock.current || state.revision <= revision.current) { void doc.destroy(); return; }
              swap({ id: state.book, title: state.title, total: doc.numPages, doc }, state.page);
            } else swap(sample, state.page);
          } else showPage(state.page, revision.current >= 0);
          revision.current = state.revision;
          applyGuide(state.guidedAt === null ? null : { at: state.guidedAt, pausedAt: state.guidedPausedAt, countdown: !!state.guidedCountdown, revision: state.revision });
        }
        setStatus("synced");
      } catch (error) {
        if (closed) return;
        const code = (error as { code?: string }).code;
        if (code === "NOT_FOUND" && revision.current === -1 || code === "BAD_REQUEST") {
          missing = true; setStatus("missing"); setNotice("This invitation is invalid or the room is no longer available.");
        } else setStatus("offline");
      } finally { pending = false; }
    };
    void sync();
    const timer = window.setInterval(sync, 850);
    return () => { closed = true; clearInterval(timer); };
  }, [room, reader, showPage, swap, applyGuide, syncClock]);

  const turn = async (target: number) => {
    const next = Math.min(book.total, Math.max(1, target));
    if (guideRef.current || !Number.isFinite(next) || next === pageRef.current || busyRef.current || lock.current || (room && status !== "synced")) return;
    if (!room) { showPage(next, true); return; }
    lock.current = true;
    const from = pageRef.current;
    showPage(next, true);
    try {
      const state = await client.room.turn({ room, page: next, book: bookRef.current.id });
      revision.current = Math.max(revision.current, state.revision);
      if (state.page !== next) showPage(state.page, false);
    } catch (error) { showPage(from, false); setNotice(message(error, "Page turn didn’t sync. Try again.")); }
    finally { lock.current = false; }
  };

  const upload = async (roomId: string, local: Book, at: number) => {
    if (!local.file) throw new Error("Choose a PDF first.");
    const { book: key, url } = await client.room.prepare({ room: roomId, size: local.file.size });
    const response = await fetch(url, { method: "PUT", body: local.file, headers: { "Content-Type": "application/pdf" } });
    if (!response.ok) throw new Error("The PDF couldn’t be uploaded. Try again.");
    return client.room.publish({ room: roomId, book: key, title: local.title, total: local.total, page: at });
  };

  const chooseFile = async (file: File) => {
    if (guideRef.current || busyRef.current || lock.current) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") { setNotice("Choose a PDF file."); return; }
    if (file.size > 25 * 1024 * 1024) { setNotice("Choose a PDF under 25 MB."); return; }
    busyRef.current = true;
    setBusy("Opening PDF…"); setNotice("");
    let doc: PdfDocument | null = null;
    try {
      const buffer = await file.arrayBuffer();
      doc = await openPdf(new Uint8Array(buffer));
      if (doc.numPages > 10000) throw new Error("Choose a PDF with 10,000 pages or fewer.");
      const local = { title: file.name.replace(/\.pdf$/i, "").trim().slice(0, 180) || "Untitled PDF", total: doc.numPages, doc, file, id: null };
      if (room) {
        if (status !== "synced") throw new Error("Connect to the room before sharing another PDF.");
        setBusy("Sharing PDF…");
        const result = await upload(room, local, 1);
        revision.current = result.revision;
        swap({ ...local, id: result.book }, 1);
      } else swap(local, 1);
      doc = null;
    } catch (error) {
      if (doc) void doc.destroy();
      setNotice(message(error, "Couldn’t open this PDF. Try an unlocked PDF file."));
    } finally { busyRef.current = false; setBusy(""); }
  };

  const create = async () => {
    if (guideRef.current || busyRef.current || room) return;
    busyRef.current = true; setBusy("Creating room…"); setNotice("");
    try {
      const { room: id } = await client.room.create({ page: pageRef.current });
      if (bookRef.current.doc) {
        setBusy("Sharing PDF…");
        const result = await upload(id, bookRef.current, pageRef.current);
        swap({ ...bookRef.current, id: result.book }, result.page);
        revision.current = result.revision;
      } else revision.current = 0;
      const url = new URL(location.href); url.searchParams.set("room", id); history.replaceState(null, "", url);
      setStatus("connecting"); setRoom(id);
    } catch (error) { setNotice(message(error, "Couldn’t create the room. Try again.")); }
    finally { busyRef.current = false; setBusy(""); }
  };

  const guide = useCallback(async (action: "start" | "stop" | "advance" | "pause" | "resume", expected?: number) => {
    const current = guideRef.current;
    if (busyRef.current || lock.current || (action === "start" ? !!current : !current) || (expected !== undefined && expected !== current?.revision) || (room && status !== "synced")) return;
    if (current && ((current.pausedAt !== null && (action === "advance" || action === "pause")) || (current.pausedAt === null && action === "resume"))) return;
    lock.current = true;
    if (action !== "advance") setGuideBusy(true);
    try {
      if (action === "start") {
        const text = await readingText(bookRef.current.doc, pageRef.current);
        if (!text.some((line) => /[\p{L}\p{N}]/u.test(line))) {
          setNotice("Aucun texte sélectionnable sur cette page. Pour un PDF scanné, utilisez une version avec reconnaissance de texte (OCR).");
          return;
        }
      }
      if (room) {
        const sent = Date.now();
        const result = await client.room.guide({ room, action, book: bookRef.current.id, revision: revision.current });
        syncClock(result.serverNow, sent);
        revision.current = result.revision;
        showPage(result.page, true);
        applyGuide(result.guidedAt === null ? null : { at: result.guidedAt, pausedAt: result.guidedPausedAt, countdown: !!result.guidedCountdown, revision: result.revision });
      } else if (action === "start") {
        applyGuide({ at: Date.now() + 3000, pausedAt: null, countdown: true, revision: ++sequence.current });
      } else if (action === "pause" && current) {
        applyGuide({ ...current, pausedAt: Date.now(), revision: ++sequence.current });
      } else if (action === "resume" && current?.pausedAt != null) {
        applyGuide({ ...current, at: current.at + (Date.now() - current.pausedAt), pausedAt: null, revision: ++sequence.current });
      } else if (action === "advance" && pageRef.current < bookRef.current.total) {
        showPage(pageRef.current + 1, true);
        applyGuide({ at: Date.now() + 600, pausedAt: null, countdown: false, revision: ++sequence.current });
      } else applyGuide(null);
    } catch (error) {
      if (action !== "advance" && (error as { code?: string }).code !== "CONFLICT") setNotice("Impossible de modifier la lecture guidée. Réessayez.");
    } finally { lock.current = false; if (action !== "advance") setGuideBusy(false); }
  }, [room, status, syncClock, showPage, applyGuide]);

  const leave = () => {
    const url = new URL(location.href); url.searchParams.delete("room"); history.replaceState(null, "", url);
    revision.current = -1; clockOffset.current = 0; clockLatency.current = Infinity; applyGuide(null); setRoom(null); setStatus("solo"); setActive(1); setNotice("");
    if (bookRef.current.doc && !bookRef.current.file) swap(sample, 1);
    else swap({ ...bookRef.current, id: null }, pageRef.current);
  };
  return { room, book, page, flip, status, active, busy, notice, setNotice, chooseFile, create, leave, turn, guided, guide, guideBusy, guidedClock };
}
