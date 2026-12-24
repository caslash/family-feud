import type { Cue, Question, TeamId } from '@family-feud/types';
import { type ActorRefFrom, assertEvent, assign, sendTo } from 'xstate';
import { type FmEntry, freshGame, type GameContext } from './game.context';
import type { GameEvent } from './game.events';
import {
  FM_QUESTION_COUNT,
  fmPoints,
  otherTeam,
  roundMultiplier,
  seekConnected,
} from './game.rules';
import type { socketActor } from './game.socket.actor';

const gameAssign = assign<GameContext, GameEvent, undefined, GameEvent, never>;

// The 5th generic is the raising machine's event union, not the sent event.
const sendCue = (cue: (context: GameContext, event: GameEvent) => Cue) =>
  sendTo<
    GameContext,
    GameEvent,
    undefined,
    ActorRefFrom<typeof socketActor>,
    GameEvent
  >('socket', ({ context, event }) => ({
    type: 'CUE',
    ...cue(context, event),
  }));

/* ---------- people ---------- */

const setDisplayPresence = gameAssign(({ event }) => {
  assertEvent(event, 'DISPLAY_PRESENCE');
  return event.role === 'host'
    ? { hostConnected: event.connected }
    : { boardConnected: event.connected };
});

const setPlayerPresence = gameAssign(({ context, event }) => {
  assertEvent(event, 'PLAYER_PRESENCE');
  const player = context.players[event.playerId];
  if (!player) return {};
  return {
    players: {
      ...context.players,
      [player.id]: { ...player, connected: event.connected },
    },
  };
});

/** Moves someone in the lineups while keeping whoever is up next up next. */
function placePlayer(
  context: GameContext,
  playerId: string,
  destination: { teamId: TeamId; index: number } | null,
): Pick<GameContext, 'lineup' | 'turn'> {
  const lineup = { ...context.lineup };
  const turn = { ...context.turn };
  for (const team of ['home', 'away'] as const) {
    const current = lineup[team][turn[team]];
    const ids = lineup[team].filter((id) => id !== playerId);
    if (destination?.teamId === team) {
      ids.splice(destination.index, 0, playerId);
    }
    const keep = ids.indexOf(current);
    lineup[team] = ids;
    turn[team] = keep >= 0 ? keep : ids.length ? turn[team] % ids.length : 0;
  }
  return { lineup, turn };
}

const joinPlayer = gameAssign(({ context, event }) => {
  assertEvent(event, 'JOIN');
  const { playerId: id, name, teamId } = event;
  const existing = context.players[id];
  const players = {
    ...context.players,
    [id]: { id, name, teamId, connected: true },
  };
  if (existing?.teamId === teamId) return { players };
  const index = context.lineup[teamId].length;
  return { players, ...placePlayer(context, id, { teamId, index }) };
});

const movePlayer = gameAssign(({ context, event }) => {
  assertEvent(event, 'HOST_MOVE_PLAYER');
  const player = context.players[event.playerId];
  if (!player) return {};
  return {
    players: {
      ...context.players,
      [player.id]: { ...player, teamId: event.teamId },
    },
    ...placePlayer(context, player.id, event),
    ...(context.submission?.playerId === player.id && { submission: null }),
  };
});

const removePlayer = gameAssign(({ context, event }) => {
  assertEvent(event, 'HOST_REMOVE_PLAYER');
  const players = { ...context.players };
  delete players[event.playerId];
  return {
    players,
    ...placePlayer(context, event.playerId, null),
    ...(context.submission?.playerId === event.playerId && {
      submission: null,
    }),
  };
});

const setActivePlayer = gameAssign(({ context, event }) => {
  assertEvent(event, 'HOST_SET_ACTIVE_PLAYER');
  const team = context.players[event.playerId]?.teamId;
  if (!team) return {};
  return {
    turn: {
      ...context.turn,
      [team]: context.lineup[team].indexOf(event.playerId),
    },
    ...(team === context.answeringTeam && { submission: null }),
  };
});

const setTeamName = gameAssign(({ context, event }) => {
  assertEvent(event, 'HOST_SET_TEAM_NAME');
  return {
    teams: {
      ...context.teams,
      [event.teamId]: { ...context.teams[event.teamId], name: event.name },
    },
  };
});

const setSettings = gameAssign(({ context, event }) => {
  assertEvent(event, 'HOST_SET_SETTINGS');
  return { settings: { ...context.settings, ...event.settings } };
});

/* ---------- rounds ---------- */

const hidden = (question: Question): Question => ({
  prompt: question.prompt,
  answers: question.answers.map((a) => ({ ...a, revealed: false })),
});

const roundReset = (
  context: GameContext,
  roundNumber: number,
  question: Question,
) => ({
  currentQuestion: hidden(question),
  roundNumber,
  // A new pair faces off each round.
  turn: {
    home: seekConnected(context, 'home', roundNumber - 1),
    away: seekConnected(context, 'away', roundNumber - 1),
  },
  answeringTeam: null,
  controllingTeam: null,
  strikes: 0,
  boardBank: 0,
  faceoffPoints: { home: null, away: null },
  pendingStealSlot: null,
  submission: null,
  lastAward: null,
});

const startGame = gameAssign(({ context, event }) => {
  assertEvent(event, 'HOST_START_GAME');
  return roundReset(context, 1, event.question);
});

const swapQuestion = gameAssign(({ event }) => {
  assertEvent(event, 'HOST_SKIP_QUESTION');
  return { currentQuestion: hidden(event.question) };
});

const startNextRound = gameAssign(({ context, event }) => {
  assertEvent(event, 'HOST_NEXT_ROUND');
  return roundReset(context, context.roundNumber + 1, event.question);
});

const playAgain = gameAssign(({ context }) => ({
  ...freshGame(),
  teams: {
    home: { ...context.teams.home, score: 0 },
    away: { ...context.teams.away, score: 0 },
  },
}));

/* ---------- answering ---------- */

const setAnsweringTeam = gameAssign(({ context, event }) => {
  assertEvent(event, ['BUZZ', 'HOST_AWARD_BUZZ']);
  return {
    answeringTeam:
      event.type === 'BUZZ'
        ? context.players[event.playerId].teamId
        : event.teamId,
  };
});

const submitAnswer = gameAssign(({ context, event }) => {
  assertEvent(event, 'SUBMIT_ANSWER');
  return {
    submission: {
      id: context.nextSubmissionId,
      playerId: event.playerId,
      text: event.text,
      status: 'judging' as const,
      suggestion: null,
    },
    nextSubmissionId: context.nextSubmissionId + 1,
  };
});

const clearSubmission = gameAssign(() => ({ submission: null }));

/** Ids are unique per room, so a result for a cleared answer matches nothing. */
const applyJudgeResult = gameAssign(({ context, event }) => {
  assertEvent(event, 'JUDGE_RESULT');
  const { submissionId, suggestion } = event;
  if (context.submission?.id === submissionId) {
    return {
      submission: {
        ...context.submission,
        status: 'judged' as const,
        suggestion,
      },
    };
  }
  const fm = context.fastMoney;
  if (!fm) return {};
  const update = (entry: FmEntry): FmEntry =>
    entry.id !== submissionId || entry.revealed
      ? entry
      : {
          ...entry,
          status: 'judged',
          suggestion,
          slot: entry.overridden ? entry.slot : suggestion.slot,
        };
  return {
    fastMoney: {
      ...fm,
      entries: [fm.entries[0].map(update), fm.entries[1].map(update)] as [
        FmEntry[],
        FmEntry[],
      ],
    },
  };
});

/** The answering player is done; their next teammate is up. */
const advanceTurn = gameAssign(({ context }) => {
  const team = context.answeringTeam;
  if (!team) return { submission: null };
  return {
    submission: null,
    turn: {
      ...context.turn,
      [team]: seekConnected(context, team, context.turn[team] + 1),
    },
  };
});

const flipAnsweringTeam = gameAssign(({ context }) => ({
  answeringTeam: context.answeringTeam && otherTeam(context.answeringTeam),
}));

const setRevealed = (
  context: GameContext,
  slotIndex: number,
  revealed: boolean,
): Question | null =>
  context.currentQuestion && {
    ...context.currentQuestion,
    answers: context.currentQuestion.answers.map((a, i) =>
      i === slotIndex ? { ...a, revealed } : a,
    ),
  };

const revealSlotAndBank = gameAssign(({ context, event }) => {
  assertEvent(event, 'HOST_REVEAL_ANSWER');
  const points = context.currentQuestion?.answers[event.slotIndex].points ?? 0;
  return {
    currentQuestion: setRevealed(context, event.slotIndex, true),
    boardBank: context.boardBank + points,
  };
});

const revealSlotOnly = gameAssign(({ context, event }) => {
  assertEvent(event, 'HOST_REVEAL_ANSWER');
  return { currentQuestion: setRevealed(context, event.slotIndex, true) };
});

const recordFaceoffAnswer = gameAssign(({ context, event }) => {
  assertEvent(event, 'HOST_REVEAL_ANSWER');
  if (!context.answeringTeam) return {};
  return {
    faceoffPoints: {
      ...context.faceoffPoints,
      [context.answeringTeam]:
        context.currentQuestion?.answers[event.slotIndex].points ?? null,
    },
  };
});

const takeControl = gameAssign(({ context }) => ({
  controllingTeam: context.answeringTeam,
}));

const giveControlToOther = gameAssign(({ context }) => ({
  controllingTeam: context.answeringTeam && otherTeam(context.answeringTeam),
}));

const flipControl = gameAssign(({ context }) => ({
  controllingTeam:
    context.controllingTeam && otherTeam(context.controllingTeam),
}));

const beginPlay = gameAssign(({ context }) => ({
  strikes: 0,
  submission: null,
  answeringTeam: context.controllingTeam,
}));

const incrementStrike = gameAssign(({ context }) => ({
  strikes: context.strikes + 1,
}));

/** One answer for the whole team, given by the top of the lineup by default. */
const beginSteal = gameAssign(({ context }) => {
  if (!context.controllingTeam) return {};
  const stealer = otherTeam(context.controllingTeam);
  return {
    answeringTeam: stealer,
    submission: null,
    turn: { ...context.turn, [stealer]: seekConnected(context, stealer, 0) },
  };
});

const award = (
  context: GameContext,
  teamId: TeamId | null,
  bank: number,
  stolen: boolean,
): Partial<GameContext> => {
  const cleared = {
    boardBank: 0,
    pendingStealSlot: null,
    submission: null,
    answeringTeam: null,
  };
  if (!teamId) return cleared;
  const points = bank * roundMultiplier(context.roundNumber);
  const team = context.teams[teamId];
  return {
    ...cleared,
    teams: {
      ...context.teams,
      [teamId]: { ...team, score: team.score + points },
    },
    lastAward: { teamId, points, stolen },
  };
};

const commitBankToController = gameAssign(({ context }) =>
  award(context, context.controllingTeam, context.boardBank, false),
);

const stageStealReveal = gameAssign(({ context, event }) => {
  assertEvent(event, 'HOST_REVEAL_ANSWER');
  return {
    currentQuestion: setRevealed(context, event.slotIndex, true),
    pendingStealSlot: event.slotIndex,
  };
});

const cancelStealReveal = gameAssign(({ context }) => {
  if (context.pendingStealSlot === null) return {};
  return {
    currentQuestion: setRevealed(context, context.pendingStealSlot, false),
    pendingStealSlot: null,
  };
});

const commitSteal = gameAssign(({ context }) => {
  const slot = context.pendingStealSlot;
  const stolen =
    slot === null ? 0 : (context.currentQuestion?.answers[slot].points ?? 0);
  return award(
    context,
    context.controllingTeam && otherTeam(context.controllingTeam),
    context.boardBank + stolen,
    true,
  );
});

const setWinner = gameAssign(({ context }) => ({
  winner:
    context.teams.home.score >= context.teams.away.score
      ? ('home' as const)
      : ('away' as const),
}));

/* ---------- fast money ---------- */

const emptyEntries = (): FmEntry[] =>
  Array.from({ length: FM_QUESTION_COUNT }, () => ({
    id: null,
    text: null,
    slot: null,
    status: 'empty',
    suggestion: null,
    overridden: false,
    revealed: false,
  }));

const startFastMoney = gameAssign(({ event }) => {
  assertEvent(event, 'HOST_START_FAST_MONEY');
  return {
    fastMoney: {
      questions: event.questions,
      playerIds: event.playerIds,
      turn: 0 as const,
      entries: [emptyEntries(), emptyEntries()] as [FmEntry[], FmEntry[]],
      won: null,
    },
  };
});

const startClock = gameAssign(({ context }) => {
  const totalMs =
    context.settings.fmSeconds[context.fastMoney?.turn ?? 0] * 1000;
  return { clock: { endsAt: Date.now() + totalMs, totalMs } };
});

const stopClock = gameAssign(() => ({ clock: null }));

/** Updates one of the current Fast Money player's entries. */
const editEntry = (
  context: GameContext,
  index: number,
  change: Partial<FmEntry>,
): Partial<GameContext> => {
  const fm = context.fastMoney;
  if (!fm) return {};
  const entries: [FmEntry[], FmEntry[]] = [...fm.entries];
  entries[fm.turn] = entries[fm.turn].map((entry, i) =>
    i === index ? { ...entry, ...change } : entry,
  );
  return { fastMoney: { ...fm, entries } };
};

const submitFmAnswer = gameAssign(({ context, event }) => {
  assertEvent(event, 'SUBMIT_FM_ANSWER');
  return {
    ...editEntry(context, event.questionIndex, {
      id: context.nextSubmissionId,
      text: event.text,
      status: 'judging',
    }),
    nextSubmissionId: context.nextSubmissionId + 1,
  };
});

const setFmSlot = gameAssign(({ context, event }) => {
  assertEvent(event, 'HOST_FM_SET_SLOT');
  return editEntry(context, event.questionIndex, {
    slot: event.slot,
    overridden: true,
  });
});

const revealFmEntry = gameAssign(({ context, event }) => {
  assertEvent(event, 'HOST_FM_REVEAL');
  return editEntry(context, event.questionIndex, { revealed: true });
});

const nextFmPlayer = gameAssign(({ context }) => ({
  fastMoney: context.fastMoney && { ...context.fastMoney, turn: 1 as const },
}));

const settleFastMoney = gameAssign(({ context }) => {
  const fm = context.fastMoney;
  if (!fm) return {};
  let total = 0;
  for (const turn of [0, 1] as const) {
    fm.entries[turn].forEach((_, i) => (total += fmPoints(context, turn, i)));
  }
  return { fastMoney: { ...fm, won: total >= context.settings.fmGoal } };
});

export const actions = {
  setDisplayPresence,
  setPlayerPresence,
  joinPlayer,
  movePlayer,
  removePlayer,
  setActivePlayer,
  setTeamName,
  setSettings,
  startGame,
  swapQuestion,
  startNextRound,
  playAgain,
  setAnsweringTeam,
  submitAnswer,
  clearSubmission,
  applyJudgeResult,
  advanceTurn,
  flipAnsweringTeam,
  revealSlotAndBank,
  revealSlotOnly,
  recordFaceoffAnswer,
  takeControl,
  giveControlToOther,
  flipControl,
  beginPlay,
  incrementStrike,
  beginSteal,
  commitBankToController,
  stageStealReveal,
  cancelStealReveal,
  commitSteal,
  setWinner,
  startFastMoney,
  startClock,
  stopClock,
  submitFmAnswer,
  setFmSlot,
  revealFmEntry,
  nextFmPlayer,
  settleFastMoney,

  cueBuzzerOpen: sendCue(() => ({ cue: 'buzzerOpen' })),
  cueBuzz: sendCue((context) => ({
    cue: 'buzz',
    teamId: context.answeringTeam as TeamId,
  })),
  cueReveal: sendCue((_, event) => {
    assertEvent(event, 'HOST_REVEAL_ANSWER');
    return { cue: 'reveal', slotIndex: event.slotIndex };
  }),
  /** Face-off and steal misses show a single X; they do not add up. */
  cueMiss: sendCue(() => ({ cue: 'strike', count: 1 })),
  cueStrike: sendCue((context) => ({ cue: 'strike', count: context.strikes })),
  cueSteal: sendCue(() => ({ cue: 'steal' })),
  cueRoundWin: sendCue((context) => ({
    cue: 'roundWin',
    teamId: context.lastAward?.teamId ?? null,
  })),
  cueFmReveal: sendCue((context, event) => {
    assertEvent(event, 'HOST_FM_REVEAL');
    const turn = context.fastMoney?.turn ?? 0;
    return {
      cue: 'fmReveal',
      points: fmPoints(context, turn, event.questionIndex),
    };
  }),
  cueFmDuplicate: sendCue((_, event) => {
    assertEvent(event, 'SUBMIT_FM_ANSWER');
    return { cue: 'fmDuplicate', questionIndex: event.questionIndex };
  }),
  cueTimeUp: sendCue(() => ({ cue: 'timeUp' })),
  cueWin: sendCue(() => ({ cue: 'win' })),
};
