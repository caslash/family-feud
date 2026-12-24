import type { Settings, TeamId } from '@family-feud/types';
import type { HostEvent, PlayerEvent } from './game.events';

/**
 * Turns raw socket payloads into machine events. Anything malformed becomes
 * null and is dropped, so the machine only ever sees well-formed data.
 */

type Data = Record<string, unknown>;

const MAX_NAME = 20;
const MAX_ANSWER = 60;

const text = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null;
  // Strips control characters and collapses whitespace.
  const clean = value
    .replace(/[\p{Cc}\s]+/gu, ' ')
    .trim()
    .slice(0, max);
  return clean || null;
};
const team = (value: unknown): TeamId | null =>
  value === 'home' || value === 'away' ? value : null;
const index = (value: unknown): number | null =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) < 100
    ? (value as number)
    : null;
const within = (value: unknown, min: number, max: number): number | null =>
  Number.isInteger(value) &&
  (value as number) >= min &&
  (value as number) <= max
    ? (value as number)
    : null;

function settings(data: Data): Partial<Settings> {
  const result: Partial<Settings> = {};
  const targetScore = within(data.targetScore, 50, 2000);
  const fmGoal = within(data.fmGoal, 50, 500);
  if (targetScore !== null) result.targetScore = targetScore;
  if (fmGoal !== null) result.fmGoal = fmGoal;
  if (Array.isArray(data.fmSeconds) && data.fmSeconds.length === 2) {
    const [a, b] = data.fmSeconds.map((s) => within(s, 10, 120));
    if (a !== null && b !== null) result.fmSeconds = [a, b];
  }
  return result;
}

const bare =
  <T extends HostEvent['type']>(type: T) =>
  () =>
    ({ type }) as HostEvent;

const HOST: Record<HostEvent['type'], (data: Data) => HostEvent | null> = {
  HOST_SET_TEAM_NAME: (d) => {
    const teamId = team(d.teamId);
    const name = text(d.name, MAX_NAME);
    return teamId && name ? { type: 'HOST_SET_TEAM_NAME', teamId, name } : null;
  },
  HOST_SET_SETTINGS: (d) => ({
    type: 'HOST_SET_SETTINGS',
    settings: settings(d),
  }),
  HOST_MOVE_PLAYER: (d) => {
    const teamId = team(d.teamId);
    const playerId = text(d.playerId, 40);
    const at = index(d.index);
    return teamId && playerId && at !== null
      ? { type: 'HOST_MOVE_PLAYER', playerId, teamId, index: at }
      : null;
  },
  HOST_REMOVE_PLAYER: (d) => {
    const playerId = text(d.playerId, 40);
    return playerId ? { type: 'HOST_REMOVE_PLAYER', playerId } : null;
  },
  HOST_SET_ACTIVE_PLAYER: (d) => {
    const playerId = text(d.playerId, 40);
    return playerId ? { type: 'HOST_SET_ACTIVE_PLAYER', playerId } : null;
  },
  HOST_AWARD_BUZZ: (d) => {
    const teamId = team(d.teamId);
    return teamId && { type: 'HOST_AWARD_BUZZ', teamId };
  },
  HOST_REVEAL_ANSWER: (d) => {
    const slotIndex = index(d.slotIndex);
    return slotIndex === null
      ? null
      : { type: 'HOST_REVEAL_ANSWER', slotIndex };
  },
  HOST_FM_SET_SLOT: (d) => {
    const questionIndex = index(d.questionIndex);
    const slot = index(d.slot);
    if (questionIndex === null || (slot === null && d.slot !== null)) {
      return null;
    }
    return { type: 'HOST_FM_SET_SLOT', questionIndex, slot };
  },
  HOST_FM_REVEAL: (d) => {
    const questionIndex = index(d.questionIndex);
    return questionIndex === null
      ? null
      : { type: 'HOST_FM_REVEAL', questionIndex };
  },
  HOST_OPEN_BUZZER: bare('HOST_OPEN_BUZZER'),
  HOST_STRIKE: bare('HOST_STRIKE'),
  HOST_CLEAR_SUBMISSION: bare('HOST_CLEAR_SUBMISSION'),
  HOST_PLAY: bare('HOST_PLAY'),
  HOST_PASS: bare('HOST_PASS'),
  HOST_CONFIRM_STEAL: bare('HOST_CONFIRM_STEAL'),
  HOST_CANCEL_STEAL: bare('HOST_CANCEL_STEAL'),
  HOST_FM_START_CLOCK: bare('HOST_FM_START_CLOCK'),
  HOST_FM_END_ANSWERING: bare('HOST_FM_END_ANSWERING'),
  HOST_FM_CONTINUE: bare('HOST_FM_CONTINUE'),
  HOST_SKIP_FAST_MONEY: bare('HOST_SKIP_FAST_MONEY'),
  HOST_PLAY_AGAIN: bare('HOST_PLAY_AGAIN'),
  HOST_END_GAME: bare('HOST_END_GAME'),
};

const PLAYER: Record<
  PlayerEvent['type'],
  (data: Data, playerId: string) => PlayerEvent | null
> = {
  JOIN: (d, playerId) => {
    const name = text(d.name, MAX_NAME);
    const teamId = team(d.teamId);
    return name && teamId ? { type: 'JOIN', playerId, name, teamId } : null;
  },
  BUZZ: (_, playerId) => ({ type: 'BUZZ', playerId }),
  PLAY: (_, playerId) => ({ type: 'PLAY', playerId }),
  PASS: (_, playerId) => ({ type: 'PASS', playerId }),
  SUBMIT_ANSWER: (d, playerId) => {
    const answer = text(d.text, MAX_ANSWER);
    return answer ? { type: 'SUBMIT_ANSWER', playerId, text: answer } : null;
  },
  SUBMIT_FM_ANSWER: (d, playerId) => {
    const answer = text(d.text, MAX_ANSWER);
    const questionIndex = index(d.questionIndex);
    return answer && questionIndex !== null
      ? { type: 'SUBMIT_FM_ANSWER', playerId, questionIndex, text: answer }
      : null;
  },
};

const asData = (payload: unknown): Data =>
  payload && typeof payload === 'object' ? (payload as Data) : {};

export const parseHostEvent = (
  type: string,
  payload: unknown,
): HostEvent | null =>
  Object.hasOwn(HOST, type)
    ? HOST[type as HostEvent['type']](asData(payload))
    : null;

export const parsePlayerEvent = (
  type: string,
  payload: unknown,
  playerId: string,
): PlayerEvent | null =>
  Object.hasOwn(PLAYER, type)
    ? PLAYER[type as PlayerEvent['type']](asData(payload), playerId)
    : null;

/** The two players the host picked for Fast Money. */
export function parseFastMoneyPlayers(
  payload: unknown,
): [string, string] | null {
  const ids = asData(payload).playerIds;
  if (!Array.isArray(ids) || ids.length !== 2) return null;
  const [first, second] = ids.map((id) => text(id, 40));
  return first && second ? [first, second] : null;
}
