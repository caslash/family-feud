import { assertEvent, type GuardArgs } from 'xstate';
import type { GameContext } from './game.context';
import type { GameEvent } from './game.events';
import {
  activePlayerId,
  fmRepeatsFirstPlayer,
  fmTotal,
  otherTeam,
  upNext,
} from './game.rules';

type Args = GuardArgs<GameContext, GameEvent>;

const hasPlayerOn = (context: GameContext, team: 'home' | 'away') =>
  context.lineup[team].some((id) => context.players[id]?.connected);

export const canStart = (context: GameContext): boolean =>
  hasPlayerOn(context, 'home') && hasPlayerOn(context, 'away');

const canStartGame = ({ context }: Args) => canStart(context);

/** New players may join any time; switching teams yourself is lobby-only. */
const isNewPlayer = ({ context, event }: Args) => {
  assertEvent(event, 'JOIN');
  return !context.players[event.playerId];
};

const isUpNext = ({ context, event }: Args) => {
  assertEvent(event, 'BUZZ');
  const team = context.players[event.playerId]?.teamId;
  return !!team && upNext(context, team) === event.playerId;
};

const isDecidingTeam = ({ context, event }: Args) => {
  assertEvent(event, ['PLAY', 'PASS']);
  return (
    context.controllingTeam !== null &&
    context.players[event.playerId]?.teamId === context.controllingTeam
  );
};

const canSubmit = ({ context, event }: Args) => {
  assertEvent(event, 'SUBMIT_ANSWER');
  return (
    context.submission === null && activePlayerId(context) === event.playerId
  );
};

const isUnrevealedSlot = ({ context, event }: Args) => {
  assertEvent(event, 'HOST_REVEAL_ANSWER');
  const answer = context.currentQuestion?.answers[event.slotIndex];
  return !!answer && !answer.revealed;
};

const isTopAnswer = ({ context, event }: Args) => {
  assertEvent(event, 'HOST_REVEAL_ANSWER');
  const answers = context.currentQuestion?.answers ?? [];
  const top = Math.max(...answers.map((a) => a.points));
  return (
    answers[event.slotIndex]?.points === top &&
    !answers[event.slotIndex].revealed
  );
};

const secondBeatsFirst = ({ context, event }: Args) => {
  assertEvent(event, 'HOST_REVEAL_ANSWER');
  const answer = context.currentQuestion?.answers[event.slotIndex];
  if (!answer || answer.revealed || !context.answeringTeam) return false;
  const first = context.faceoffPoints[otherTeam(context.answeringTeam)];
  return first === null || answer.points > first;
};

const firstTeamHasAnswer = ({ context }: Args) =>
  context.answeringTeam !== null &&
  context.faceoffPoints[otherTeam(context.answeringTeam)] !== null;

const isBoardComplete = ({ context }: Args) =>
  context.currentQuestion?.answers.every((a) => a.revealed) ?? false;

const reachedMaxStrikes = ({ context }: Args) => context.strikes >= 3;

const targetReached = ({ context }: Args) =>
  context.teams.home.score >= context.settings.targetScore ||
  context.teams.away.score >= context.settings.targetScore;

const areWinningPlayers = ({ context, event }: Args) => {
  assertEvent(event, 'HOST_START_FAST_MONEY');
  return event.playerIds.every(
    (id) =>
      context.players[id] && context.players[id].teamId === context.winner,
  );
};

const isOpenFmQuestion = ({ context, event }: Args): boolean => {
  assertEvent(event, 'SUBMIT_FM_ANSWER');
  const fm = context.fastMoney;
  if (!fm || fm.playerIds[fm.turn] !== event.playerId) return false;
  return fm.entries[fm.turn][event.questionIndex]?.status === 'empty';
};

const isFmRepeat = (args: Args) => {
  assertEvent(args.event, 'SUBMIT_FM_ANSWER');
  return (
    isOpenFmQuestion(args) &&
    fmRepeatsFirstPlayer(
      args.context,
      args.event.questionIndex,
      args.event.text,
    )
  );
};

const allFmAnswered = ({ context }: Args) => {
  const fm = context.fastMoney;
  return !!fm && fm.entries[fm.turn].every((e) => e.status !== 'empty');
};

const canEditFmEntry = ({ context, event }: Args) => {
  assertEvent(event, ['HOST_FM_SET_SLOT', 'HOST_FM_REVEAL']);
  const fm = context.fastMoney;
  const entry = fm?.entries[fm.turn][event.questionIndex];
  if (!fm || !entry || entry.revealed) return false;
  return (
    event.type === 'HOST_FM_REVEAL' ||
    event.slot === null ||
    !!fm.questions[event.questionIndex].answers[event.slot]
  );
};

const allFmRevealed = ({ context }: Args) => {
  const fm = context.fastMoney;
  return !!fm && fm.entries[fm.turn].every((e) => e.revealed);
};

const isFmFinished = (args: Args) =>
  allFmRevealed(args) &&
  (args.context.fastMoney?.turn === 1 ||
    fmTotal(args.context) >= args.context.settings.fmGoal);

export const guards = {
  canStartGame,
  isNewPlayer,
  isUpNext,
  isDecidingTeam,
  canSubmit,
  isUnrevealedSlot,
  isTopAnswer,
  secondBeatsFirst,
  firstTeamHasAnswer,
  isBoardComplete,
  reachedMaxStrikes,
  targetReached,
  areWinningPlayers,
  isOpenFmQuestion,
  isFmRepeat,
  allFmAnswered,
  canEditFmEntry,
  allFmRevealed,
  isFmFinished,
};
