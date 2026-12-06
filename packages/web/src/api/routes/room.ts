import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { ORPCError } from "@orpc/server";
import { and, count, eq, gte, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { base } from "../__core/app";
import { db } from "../database";
import { readers, rooms } from "../database/schema";

const id = z.uuid();
const page = z.number().int().min(1).max(10000);
const maxBytes = 25 * 1024 * 1024;
const storage = new S3Client({ region: "auto", endpoint: process.env.S3_ENDPOINT, requestChecksumCalculation: "WHEN_REQUIRED", credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID!, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY! } });
const bucket = process.env.S3_BUCKET!;
const bookKey = (room: string, book: string) => `folio/${room}/${book}.pdf`;
async function getRoom(room: string) {
  const [current] = await db.select().from(rooms).where(eq(rooms.id, room));
  if (!current) throw new ORPCError("NOT_FOUND", { message: "This reading room could not be found." });
  return current;
}
export const room = {
  create: base.input(z.object({ page })).handler(async ({ input }) => {
    const room = crypto.randomUUID();
    await db.insert(rooms).values({ id: room, title: "Alice’s Adventures in Wonderland", total: 24, page: Math.min(input.page, 24) });
    return { room };
  }),
  sync: base.input(z.object({ room: id, reader: id })).handler(async ({ input }) => {
    const current = await getRoom(input.room);
    const now = Date.now();
    await db.batch([
      db.insert(readers).values({ room: input.room, reader: input.reader, seen: now }).onConflictDoUpdate({ target: [readers.room, readers.reader], set: { seen: now } }),
      db.delete(readers).where(and(eq(readers.room, input.room), lt(readers.seen, now - 15000))),
    ]);
    const [presence] = await db.select({ total: count() }).from(readers).where(and(eq(readers.room, input.room), gte(readers.seen, now - 15000)));
    return { ...current, active: presence?.total ?? 1, serverNow: Date.now() };
  }),
  turn: base.input(z.object({ room: id, page, book: id.nullable() })).handler(async ({ input }) => {
    const current = await getRoom(input.room);
    if (current.guidedAt !== null) throw new ORPCError("CONFLICT", { message: "La lecture guidée est en cours." });
    if (current.book !== input.book) throw new ORPCError("CONFLICT", { message: "Someone opened another book." });
    const [next] = await db.update(rooms).set({ page: Math.min(input.page, current.total), revision: sql`${rooms.revision} + 1` }).where(and(eq(rooms.id, input.room), eq(rooms.revision, current.revision))).returning({ page: rooms.page, revision: rooms.revision });
    if (!next) throw new ORPCError("CONFLICT", { message: "Another reader just turned the page." });
    return next;
  }),
  guide: base.input(z.object({ room: id, book: id.nullable(), revision: z.number().int().nonnegative(), action: z.enum(["start", "stop", "advance", "pause", "resume"]) })).handler(async ({ input }) => {
    const current = await getRoom(input.room);
    const { action } = input;
    if (current.book !== input.book || current.revision !== input.revision || (action === "start" ? current.guidedAt !== null : current.guidedAt === null)) throw new ORPCError("CONFLICT");
    const now = Date.now();
    const paused = current.guidedPausedAt;
    if ((action === "pause" && paused !== null) || (action === "resume" && paused === null) || (action === "advance" && (paused !== null || current.guidedAt! > now))) throw new ORPCError("CONFLICT");
    const nextPage = action === "advance" && current.page < current.total ? current.page + 1 : current.page;
    const startAt = action === "start" ? now + 4700 : action === "advance" && nextPage !== current.page ? now + 1700 : null;
    const keepPage = action === "pause" || action === "resume";
    const [next] = await db.update(rooms).set({ page: nextPage, guidedAt: action === "pause" ? current.guidedAt : action === "resume" ? current.guidedAt! + (now - paused!) : startAt, guidedPausedAt: action === "pause" ? now : null, guidedCountdown: keepPage ? current.guidedCountdown : action === "start" ? 1 : 0, revision: sql`${rooms.revision} + 1` }).where(and(eq(rooms.id, input.room), eq(rooms.revision, current.revision))).returning();
    if (!next) throw new ORPCError("CONFLICT");
    return { ...next, serverNow: Date.now() };
  }),
  prepare: base.input(z.object({ room: id, size: z.number().int().min(5).max(maxBytes) })).handler(async ({ input }) => {
    await getRoom(input.room);
    const book = crypto.randomUUID();
    const url = await getSignedUrl(storage, new PutObjectCommand({ Bucket: bucket, Key: bookKey(input.room, book), ContentType: "application/pdf", ContentLength: input.size }), { expiresIn: 300 });
    return { book, url };
  }),
  publish: base.input(z.object({ room: id, book: id, title: z.string().trim().min(1).max(180), total: page, page })).handler(async ({ input }) => {
    await getRoom(input.room);
    const object = await storage.send(new HeadObjectCommand({ Bucket: bucket, Key: bookKey(input.room, input.book) })).catch(() => null);
    if (!object || !object.ContentLength || object.ContentLength > maxBytes || object.ContentType !== "application/pdf") throw new ORPCError("BAD_REQUEST", { message: "The PDF upload could not be verified." });
    const [current] = await db.update(rooms).set({ guidedAt: null, guidedPausedAt: null, guidedCountdown: 0, book: input.book, title: input.title, total: input.total, page: Math.min(input.page, input.total), revision: sql`${rooms.revision} + 1` }).where(eq(rooms.id, input.room)).returning();
    return current!;
  }),
  open: base.input(z.object({ room: id, book: id })).handler(async ({ input }) => {
    const current = await getRoom(input.room);
    if (current.book !== input.book) throw new ORPCError("NOT_FOUND");
    const url = await getSignedUrl(storage, new GetObjectCommand({ Bucket: bucket, Key: bookKey(input.room, input.book) }), { expiresIn: 3600 });
    return { url };
  }),
};
