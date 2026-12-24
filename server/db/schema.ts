import { sql } from 'drizzle-orm'
import { bigint, boolean, check, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, unique, uuid, varchar } from 'drizzle-orm/pg-core'
import type { SettlementLine } from '../../shared/schemas/settlement'

export const roomStatus = pgEnum('room_status', ['open', 'settled'])
export const paymentStatus = pgEnum('payment_status', ['unpaid', 'paid'])

export const rooms = pgTable('rooms', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: varchar('slug', { length: 6 }).notNull().unique(),
  merchantName: text('merchant_name'),
  currency: varchar('currency', { length: 3 }).notNull(),
  taxCents: integer('tax_cents').notNull(),
  serviceChargeCents: integer('service_charge_cents').notNull(),
  discountCents: integer('discount_cents').notNull(),
  roundingCents: integer('rounding_cents').notNull(),
  grandTotalCents: integer('grand_total_cents').notNull(),
  duitnowQrDataUrl: text('duitnow_qr_data_url'),
  // Legacy column; no longer read or written by the app.
  duitnowEmvPayload: text('duitnow_emv_payload'),
  duitnowIdLabel: text('duitnow_id_label'),
  hostTokenHash: varchar('host_token_hash', { length: 64 }).notNull(),
  status: roomStatus('status').notNull().default('open'),
  claimsBackup: jsonb('claims_backup').$type<Record<string, string[]>>(),
  claimsBackedUpAt: timestamp('claims_backed_up_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, table => [check('rooms_slug_format', sql`${table.slug} ~ '^[a-z0-9]{6}$'`)])

export const roomItems = pgTable('room_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  roomId: uuid('room_id').notNull().references(() => rooms.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  priceCents: integer('price_cents').notNull(),
  sortOrder: integer('sort_order').notNull(),
}, table => [unique().on(table.roomId, table.sortOrder)])

export const participantShares = pgTable('participant_shares', {
  roomId: uuid('room_id').notNull().references(() => rooms.id, { onDelete: 'cascade' }),
  guestId: text('guest_id').notNull(),
  subtotalCents: bigint('subtotal_cents', { mode: 'number' }).notNull(),
  extraCents: bigint('extra_cents', { mode: 'number' }).notNull(),
  totalCents: bigint('total_cents', { mode: 'number' }).notNull(),
  nickname: text('nickname').notNull().default('Guest'),
  lines: jsonb('lines').$type<SettlementLine[]>().notNull().default([]),
  paymentCents: bigint('payment_cents', { mode: 'number' }),
  paid: boolean('paid').notNull().default(false), // Legacy self-report; never treated as verified.
  status: paymentStatus('status').notNull().default('unpaid'),
  paymentRefTail: varchar('payment_ref_tail', { length: 4 }),
  paymentRefHash: varchar('payment_ref_hash', { length: 64 }).unique(),
}, table => [primaryKey({ columns: [table.roomId, table.guestId] })])

export const roomGuests = pgTable('room_guests', {
  roomId: uuid('room_id').notNull().references(() => rooms.id, { onDelete: 'cascade' }),
  guestId: text('guest_id').notNull(),
  paymentTokenHash: varchar('payment_token_hash', { length: 64 }).notNull(),
}, table => [primaryKey({ columns: [table.roomId, table.guestId] })])