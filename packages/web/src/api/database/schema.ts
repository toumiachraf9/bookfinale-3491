import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
export const rooms = sqliteTable("folio_rooms", {
  id: text().primaryKey(), title: text().notNull(), book: text(), total: integer().notNull(), page: integer().notNull(), guidedAt: integer(), guidedPausedAt: integer(), guidedCountdown: integer().notNull().default(0), revision: integer().notNull().default(0),
});
export const readers = sqliteTable("folio_readers", {
  room: text().notNull().references(() => rooms.id), reader: text().notNull(), seen: integer().notNull(),
}, (t) => [primaryKey({ columns: [t.room, t.reader] })]);
