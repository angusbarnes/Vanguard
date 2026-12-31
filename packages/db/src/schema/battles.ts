import {
  boolean,
  index,
  jsonb,
  bigint,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  integer,
  doublePrecision,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { players } from './players';
import { worlds } from './world';

/**
 * Battles (spec 18.6). Timestamps are game time. A battle is never deleted or
 * reopened: completed ones are the history.
 */

export const battleStatusEnum = pgEnum('battle_status', ['active', 'completed']);

export const participantStatusEnum = pgEnum('battle_participant_status', [
  'fighting',
  'retreating',
  'retreated',
  'destroyed',
  'survived',
]);

/** Quantities by unit id. */
type Units = Record<string, number>;

/** The ground, buildings, stance and supplies of an army in one round. */
type Conditions = {
  terrain?: string;
  dugIn?: boolean;
  stance?: 'standard' | 'assault' | 'hold';
  cover?: number;
  capital?: number;
  supply?: { ammunition: number; fuel: number; shells: number };
};

export const battles = pgTable(
  'battles',
  {
    id: uuid('id').primaryKey(),
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id),
    status: battleStatusEnum('status').notNull(),
    /** Random, for example "War of Berries". */
    name: text('name').notNull(),
    /** Decides everything random about the battle. Never leaves the server. */
    seed: bigint('seed', { mode: 'number' }).notNull(),
    locationX: doublePrecision('location_x').notNull(),
    locationY: doublePrecision('location_y').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    /** Null when completed. */
    nextRoundAt: timestamp('next_round_at', { withTimezone: true }),
    /** Rounds fought so far. */
    round: integer('round').notNull(),
    /** Side 1 or 2. Null while it lasts, and when nobody was left. */
    winner: smallint('winner').$type<1 | 2>(),
  },
  (t) => [index('battles_world_status_idx').on(t.worldId, t.status)],
);

/** An army in a battle. A side is simply the number 1 or 2. */
export const battleParticipants = pgTable(
  'battle_participants',
  {
    battleId: uuid('battle_id')
      .notNull()
      .references(() => battles.id),
    /** Refers to `armies`; not a foreign key because the two tables refer to each other. */
    armyId: uuid('army_id').notNull(),
    ownerPlayerId: uuid('owner_player_id')
      .notNull()
      .references(() => players.id),
    side: smallint('side').$type<1 | 2>().notNull(),
    status: participantStatusEnum('status').notNull(),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull(),
    leftAt: timestamp('left_at', { withTimezone: true }),
    /** Everything it brought in; what is left is this less the losses. */
    initialUnits: jsonb('initial_units').$type<Units>().notNull(),
    losses: jsonb('losses').$type<Units>().notNull(),
    /** It had dug in when the battle reached it, and has not moved since. */
    dugIn: boolean('dug_in').notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.battleId, t.armyId] }),
    index('battle_participants_owner_idx').on(t.ownerPlayerId),
  ],
);

export const battleRounds = pgTable(
  'battle_rounds',
  {
    battleId: uuid('battle_id')
      .notNull()
      .references(() => battles.id),
    round: integer('round').notNull(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }).notNull(),
    /** Units lost, by army id. */
    losses: jsonb('losses').$type<Record<string, Units>>().notNull(),
    /** Units left on each side afterwards. */
    sizeOne: integer('size_one').notNull(),
    sizeTwo: integer('size_two').notNull(),
    /** What each army fought with and against, by army id (spec 14.11). */
    conditions: jsonb('conditions').$type<Record<string, Conditions>>().notNull().default({}),
  },
  (t) => [primaryKey({ columns: [t.battleId, t.round] })],
);

/** Graves a player has cleared from their own map (spec 14.7). */
export const honoredGraves = pgTable(
  'honored_graves',
  {
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    battleId: uuid('battle_id')
      .notNull()
      .references(() => battles.id, { onDelete: 'cascade' }),
    honoredAt: timestamp('honored_at', { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.battleId] })],
);

export type BattleRow = typeof battles.$inferSelect;
export type BattleParticipantRow = typeof battleParticipants.$inferSelect;
