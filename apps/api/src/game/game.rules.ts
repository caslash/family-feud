import type { TeamId } from '@family-feud/types';
import { sameAnswer } from '../judge/match';
import type { GameContext } from './game.context';

/** Pure helpers shared by actions, guards and views. */

export const FM_QUESTION_COUNT = 5;

export const otherTeam = (teamId: TeamId): TeamId =>
  teamId === 'home' ? 'away' : 'home';

export const roundMultiplier = (roundNumber: number): number =>
  roundNumber <= 2 ? 1 : roundNumber === 3 ? 2 : 3;

export const upNext = (context: GameContext, team: TeamId): string | null =>
  context.lineup[team][context.turn[team]] ?? null;

export const activePlayerId = (context: GameContext): string | null =>
  context.answeringTeam ? upNext(context, context.answeringTeam) : null;

/**
 * First connected player at or after `from`, wrapping around. Falls back to
 * `from` itself when nobody on the team is connected, so the host can still
 * run the round out loud.
 */
export function seekConnected(
  context: Pick<GameContext, 'lineup' | 'players'>,
  team: TeamId,
  from: number,
): number {
  const ids = context.lineup[team];
  if (ids.length === 0) return 0;
  for (let step = 0; step < ids.length; step++) {
    const index = (from + step) % ids.length;
    if (context.players[ids[index]]?.connected) return index;
  }
  return from % ids.length;
}

export function fmIsDuplicate(context: GameContext, index: number): boolean {
  const fm = context.fastMoney;
  if (!fm) return false;
  const [first, second] = [fm.entries[0][index], fm.entries[1][index]];
  return second.slot !== null && second.slot === first.slot;
}

export function fmPoints(
  context: GameContext,
  turn: 0 | 1,
  index: number,
): number {
  const fm = context.fastMoney;
  const slot = fm?.entries[turn][index].slot ?? null;
  if (!fm || slot === null) return 0;
  if (turn === 1 && fmIsDuplicate(context, index)) return 0;
  return fm.questions[index].answers[slot]?.points ?? 0;
}

/** Sum of the points already shown to the room. */
export function fmTotal(context: GameContext): number {
  const fm = context.fastMoney;
  if (!fm) return 0;
  let total = 0;
  for (const turn of [0, 1] as const) {
    fm.entries[turn].forEach((entry, index) => {
      if (entry.revealed) total += fmPoints(context, turn, index);
    });
  }
  return total;
}

/** Would player 2 be repeating player 1? Checked before accepting the text. */
export function fmRepeatsFirstPlayer(
  context: GameContext,
  index: number,
  text: string,
): boolean {
  const fm = context.fastMoney;
  if (!fm || fm.turn !== 1) return false;
  const first = fm.entries[0][index];
  return sameAnswer(
    text,
    first.text,
    first.slot === null ? null : fm.questions[index].answers[first.slot].text,
  );
}
