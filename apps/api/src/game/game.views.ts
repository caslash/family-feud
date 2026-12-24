import type {
  BaseView,
  BoardSlot,
  BoardView,
  HostView,
  JudgeStatus,
  Phase,
  PlayerView,
  TeamId,
  TeamView,
} from '@family-feud/types';
import type { GameContext } from './game.context';
import { canStart } from './game.guards';
import {
  activePlayerId,
  fmIsDuplicate,
  fmPoints,
  fmTotal,
  roundMultiplier,
  upNext,
} from './game.rules';

/**
 * Projects the machine into what each kind of client may see. The host is the
 * only one who ever receives unrevealed answers.
 */

const PHASES: [path: string, phase: Phase][] = [
  ['roundActive.faceoff.ready', 'faceoffReady'],
  ['roundActive.faceoff.buzzerOpen', 'buzzerOpen'],
  ['roundActive.faceoff.controlDecision', 'controlDecision'],
  ['roundActive.faceoff', 'faceoffAnswer'],
  ['roundActive.play.steal.confirmingSteal', 'stealConfirm'],
  ['roundActive.play.steal', 'steal'],
  ['roundActive.play', 'play'],
  ['roundEnd.revealingBoard', 'roundReveal'],
  ['roundEnd', 'roundOver'],
  ['fastMoney.setup', 'fmSetup'],
  ['fastMoney.ready', 'fmReady'],
  ['fastMoney.answering', 'fmAnswering'],
  ['fastMoney.review', 'fmReview'],
  ['gameOver', 'gameOver'],
  ['closed', 'closed'],
];

const pathOf = (value: unknown): string =>
  typeof value === 'string'
    ? value
    : Object.entries(value as Record<string, unknown>)
        .map(([key, child]) => `${key}.${pathOf(child)}`)
        .join();

export const phaseOf = (value: unknown): Phase => {
  const path = pathOf(value);
  return PHASES.find(([prefix]) => path.startsWith(prefix))?.[1] ?? 'lobby';
};

const teamView = (context: GameContext, id: TeamId): TeamView => ({
  ...context.teams[id],
  id,
  players: context.lineup[id].map((playerId) => context.players[playerId]),
  upNextId: upNext(context, id),
});

const ANSWERING: Phase[] = ['faceoffAnswer', 'play', 'steal'];

function baseView(context: GameContext, phase: Phase): BaseView {
  return {
    roomCode: context.roomCode,
    phase,
    roundNumber: context.roundNumber,
    multiplier: roundMultiplier(context.roundNumber),
    teams: { home: teamView(context, 'home'), away: teamView(context, 'away') },
    answeringTeam: context.answeringTeam,
    controllingTeam: context.controllingTeam,
    activePlayerId: ANSWERING.includes(phase) ? activePlayerId(context) : null,
    strikes: context.strikes,
    bank: context.boardBank,
    lastAward: context.lastAward,
    winner: context.winner,
    settings: context.settings,
    hostConnected: context.hostConnected,
    boardConnected: context.boardConnected,
    clock: context.clock && {
      remainingMs: Math.max(0, context.clock.endsAt - Date.now()),
      totalMs: context.clock.totalMs,
    },
  };
}

/** The question stays secret until the buzzer opens, so nobody reads ahead. */
const visiblePrompt = (context: GameContext, phase: Phase): string | null =>
  phase === 'lobby' || phase === 'faceoffReady' || context.winner
    ? null
    : (context.currentQuestion?.prompt ?? null);

export function hostView(
  context: GameContext,
  phase: Phase,
  judge: JudgeStatus,
): HostView {
  const fm = context.fastMoney;
  const entries = (turn: 0 | 1) =>
    (fm?.entries[turn] ?? []).map((entry, i) => ({
      text: entry.text,
      slot: entry.slot,
      points: fmPoints(context, turn, i),
      duplicate: turn === 1 && fmIsDuplicate(context, i),
      judging: entry.status === 'judging' && !entry.overridden,
      suggestion: entry.suggestion,
      revealed: entry.revealed,
    }));
  return {
    ...baseView(context, phase),
    role: 'host',
    question: context.currentQuestion,
    submission: context.submission,
    judge,
    canStart: canStart(context),
    fastMoney: fm && {
      questions: fm.questions,
      playerIds: fm.playerIds,
      turn: fm.turn,
      entries: [entries(0), entries(1)],
      total: fmTotal(context),
      won: fm.won,
    },
  };
}

export function boardView(context: GameContext, phase: Phase): BoardView {
  const fm = context.fastMoney;
  const firstColumnHidden =
    fm?.turn === 1 && (phase === 'fmReady' || phase === 'fmAnswering');
  const cell = (turn: 0 | 1, i: number): BoardSlot => {
    const entry = fm?.entries[turn][i];
    if (!entry?.revealed || (turn === 0 && firstColumnHidden)) return null;
    return { text: entry.text ?? '', points: fmPoints(context, turn, i) };
  };
  return {
    ...baseView(context, phase),
    role: 'board',
    prompt: visiblePrompt(context, phase),
    slots: (context.currentQuestion?.answers ?? []).map((a) =>
      a.revealed ? { text: a.text, points: a.points } : null,
    ),
    submission: context.submission && {
      playerId: context.submission.playerId,
      text: context.submission.text,
    },
    fastMoney: fm && {
      playerIds: fm.playerIds,
      turn: fm.turn,
      // Player 2 can see the TV, so a prompt appears only once it is answered
      // out loud during the reveal.
      rows: fm.questions.map((question, i) => ({
        prompt:
          !firstColumnHidden && fm.entries.some((e) => e[i].revealed)
            ? question.prompt
            : null,
        cells: [cell(0, i), cell(1, i)],
      })),
      firstColumnHidden,
      total: fmTotal(context),
      won: fm.won,
    },
  };
}

export function playerView(
  context: GameContext,
  phase: Phase,
  playerId: string,
): PlayerView {
  const me = context.players[playerId] ?? null;
  const base = baseView(context, phase);
  const isActive = me !== null && base.activePlayerId === playerId;
  const fm = context.fastMoney;
  const onTheClock =
    phase === 'fmAnswering' && fm?.playerIds[fm.turn] === playerId;
  return {
    ...base,
    role: 'player',
    me,
    prompt: visiblePrompt(context, phase),
    canBuzz:
      phase === 'buzzerOpen' &&
      me !== null &&
      upNext(context, me.teamId) === playerId,
    canAnswer: isActive && context.submission === null,
    canDecide:
      phase === 'controlDecision' && me?.teamId === context.controllingTeam,
    submittedText:
      context.submission?.playerId === playerId
        ? context.submission.text
        : null,
    fastMoney: onTheClock
      ? fm.questions.map((question, i) => ({
          prompt: question.prompt,
          answered: fm.entries[fm.turn][i].status !== 'empty',
        }))
      : null,
  };
}
