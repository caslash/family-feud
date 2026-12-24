import type { Cue, Question } from '@family-feud/types';
import type { Namespace } from 'socket.io';
import { createActor, type Actor } from 'xstate';
import type { GameEvent } from './game.events';
import { createGameMachine } from './game.machine';
import { boardView, hostView, phaseOf, playerView } from './game.views';

const sent = vi.hoisted(() => [] as Cue[]);
vi.mock('./game.socket.actor', async () => {
  const { fromCallback } = await import('xstate');
  return {
    socketActor: fromCallback(({ receive }) =>
      receive((event) => sent.push(event as unknown as Cue)),
    ),
  };
});

type Game = Actor<ReturnType<typeof createGameMachine>>;

const question = (prompt = 'Q'): Question => ({
  prompt,
  answers: ['first', 'second', 'third'].map((text, i) => ({
    text,
    points: 30 - i * 10,
    revealed: true, // the machine must hide these itself
  })),
});
const fmQuestions = Array.from({ length: 5 }, (_, i) => ({
  prompt: `FM${i}`,
  answers: [
    { text: 'alpha', points: 40, revealed: false },
    { text: 'beta', points: 25, revealed: false },
  ],
}));

const HOME = ['h1', 'h2', 'h3'];
const AWAY = ['a1', 'a2'];

function lobby(): Game {
  sent.length = 0;
  const game = createActor(
    createGameMachine({
      io: {} as Namespace,
      roomId: 'BCDF',
      questions: {
        getRandomStandard: () => null,
        getRandomFastMoney: () => [],
      },
    }),
  ).start();
  for (const [ids, teamId] of [
    [HOME, 'home'],
    [AWAY, 'away'],
  ] as const) {
    for (const playerId of ids) {
      game.send({ type: 'JOIN', playerId, name: playerId, teamId });
    }
  }
  return game;
}
const send = (game: Game, ...events: (GameEvent | GameEvent['type'])[]) =>
  events.forEach((e) =>
    game.send(typeof e === 'string' ? ({ type: e } as GameEvent) : e),
  );
const reveal = (slotIndex: number): GameEvent => ({
  type: 'HOST_REVEAL_ANSWER',
  slotIndex,
});
const phase = (game: Game) => phaseOf(game.getSnapshot().value);
const ctx = (game: Game) => game.getSnapshot().context;
const active = (game: Game) => boardView(ctx(game), phase(game)).activePlayerId;

function started(): Game {
  const game = lobby();
  send(game, { type: 'HOST_START_GAME', question: question() });
  return game;
}
/** Home wins the face-off with the top answer and plays. */
function playing(): Game {
  const game = started();
  send(
    game,
    'HOST_OPEN_BUZZER',
    { type: 'BUZZ', playerId: 'h1' },
    reveal(0),
    'HOST_PLAY',
  );
  return game;
}
function wonBy(target = 50): Game {
  const game = lobby();
  send(
    game,
    { type: 'HOST_SET_SETTINGS', settings: { targetScore: target } },
    { type: 'HOST_START_GAME', question: question() },
    'HOST_OPEN_BUZZER',
    { type: 'BUZZ', playerId: 'h1' },
    reveal(0),
    'HOST_PLAY',
    reveal(1),
    reveal(2),
  );
  return game;
}

describe('lobby', () => {
  it('needs a connected player on both teams', () => {
    const game = lobby();
    for (const playerId of AWAY) {
      send(game, { type: 'PLAYER_PRESENCE', playerId, connected: false });
    }
    send(game, { type: 'HOST_START_GAME', question: question() });
    expect(phase(game)).toBe('lobby');
    send(
      game,
      { type: 'PLAYER_PRESENCE', playerId: 'a2', connected: true },
      { type: 'HOST_START_GAME', question: question() },
    );
    expect(phase(game)).toBe('faceoffReady');
  });

  it('lets players switch teams only before the game starts', () => {
    const game = lobby();
    const swap: GameEvent = {
      type: 'JOIN',
      playerId: 'h1',
      name: 'Zed',
      teamId: 'away',
    };
    send(game, swap);
    expect(ctx(game).lineup).toEqual({
      home: ['h2', 'h3'],
      away: ['a1', 'a2', 'h1'],
    });
    send(
      game,
      { type: 'HOST_START_GAME', question: question() },
      { ...swap, teamId: 'home' },
    );
    expect(ctx(game).players.h1.teamId).toBe('away');
  });
});

describe('face-off', () => {
  it('only lets the two players who are up buzz, first one wins', () => {
    const game = started();
    send(game, { type: 'BUZZ', playerId: 'h1' });
    expect(phase(game)).toBe('faceoffReady');
    send(game, 'HOST_OPEN_BUZZER', { type: 'BUZZ', playerId: 'h2' });
    expect(phase(game)).toBe('buzzerOpen');
    send(
      game,
      { type: 'BUZZ', playerId: 'a1' },
      { type: 'BUZZ', playerId: 'h1' },
    );
    expect(active(game)).toBe('a1');
  });

  it('gives control to the higher answer', () => {
    const game = started();
    send(game, 'HOST_OPEN_BUZZER', { type: 'BUZZ', playerId: 'h1' }, reveal(2));
    expect(active(game)).toBe('a1');
    send(game, reveal(1));
    expect(phase(game)).toBe('controlDecision');
    expect(ctx(game).controllingTeam).toBe('away');
    expect(ctx(game).boardBank).toBe(30);
  });

  it('keeps control with the first team when the second does worse', () => {
    const game = started();
    send(
      game,
      'HOST_OPEN_BUZZER',
      { type: 'BUZZ', playerId: 'h1' },
      reveal(1),
      reveal(1), // already up: must not count as the second answer
    );
    expect(phase(game)).toBe('faceoffAnswer');
    send(game, reveal(2));
    expect(ctx(game).controllingTeam).toBe('home');
  });

  it('alternates to new players while both sides keep missing', () => {
    const game = started();
    send(game, 'HOST_OPEN_BUZZER', { type: 'BUZZ', playerId: 'h1' });
    const order = [active(game)];
    for (let i = 0; i < 4; i++) {
      send(game, 'HOST_STRIKE');
      order.push(active(game));
    }
    expect(order).toEqual(['h1', 'a1', 'h2', 'a2', 'h3']);
    send(game, reveal(1));
    expect(ctx(game).controllingTeam).toBe('home');
    expect(ctx(game).strikes).toBe(0);
  });

  it('only lets the winning team choose play or pass', () => {
    const game = started();
    send(game, 'HOST_OPEN_BUZZER', { type: 'BUZZ', playerId: 'h1' }, reveal(0));
    send(game, { type: 'PASS', playerId: 'a1' });
    expect(phase(game)).toBe('controlDecision');
    send(game, { type: 'PASS', playerId: 'h3' });
    expect(phase(game)).toBe('play');
    expect(ctx(game).controllingTeam).toBe('away');
  });

  it('can swap a bad question before the buzzer opens', () => {
    const game = started();
    send(game, { type: 'HOST_SKIP_QUESTION', question: question('Better') });
    expect(ctx(game).currentQuestion?.prompt).toBe('Better');
    expect(ctx(game).roundNumber).toBe(1);
  });
});

describe('play', () => {
  it('moves through the lineup and skips players who dropped out', () => {
    const game = playing();
    expect(active(game)).toBe('h2');
    send(game, { type: 'PLAYER_PRESENCE', playerId: 'h3', connected: false });
    send(game, 'HOST_STRIKE');
    expect(active(game)).toBe('h1');
  });

  it('ignores taps on a revealed slot instead of using up the turn', () => {
    const game = playing();
    send(game, reveal(0), reveal(9));
    expect(active(game)).toBe('h2');
    expect(ctx(game).boardBank).toBe(30);
  });

  it('accepts one answer at a time, only from the active player', () => {
    const game = playing();
    send(
      game,
      { type: 'SUBMIT_ANSWER', playerId: 'h3', text: 'sneaky' },
      { type: 'SUBMIT_ANSWER', playerId: 'h2', text: 'one' },
      { type: 'SUBMIT_ANSWER', playerId: 'h2', text: 'two' },
    );
    expect(ctx(game).submission?.text).toBe('one');
    send(game, 'HOST_STRIKE');
    expect(ctx(game).submission).toBeNull();
  });

  it('ignores a judge result for an answer that was already handled', () => {
    const game = playing();
    send(game, { type: 'SUBMIT_ANSWER', playerId: 'h2', text: 'one' });
    const stale = ctx(game).submission!.id;
    send(game, 'HOST_STRIKE', {
      type: 'SUBMIT_ANSWER',
      playerId: 'h3',
      text: 'two',
    });
    const suggestion = { slot: 1, source: 'ai', confidence: 'high' } as const;
    send(game, { type: 'JUDGE_RESULT', submissionId: stale, suggestion });
    expect(ctx(game).submission).toMatchObject({
      text: 'two',
      status: 'judging',
    });
  });

  it('lets the host pick who answers and rearrange a team mid-round', () => {
    const game = playing();
    send(game, { type: 'HOST_SET_ACTIVE_PLAYER', playerId: 'h1' });
    expect(active(game)).toBe('h1');
    send(game, {
      type: 'HOST_MOVE_PLAYER',
      playerId: 'h3',
      teamId: 'home',
      index: 0,
    });
    expect(active(game)).toBe('h1');
    send(game, { type: 'HOST_REMOVE_PLAYER', playerId: 'h1' });
    expect(active(game)).toBe('h2');
  });

  it('awards the bank for a cleared board', () => {
    const game = playing();
    send(game, reveal(1), reveal(2));
    expect(phase(game)).toBe('roundOver');
    expect(ctx(game).teams.home.score).toBe(60);
    expect(ctx(game).lastAward).toEqual({
      teamId: 'home',
      points: 60,
      stolen: false,
    });
  });
});

describe('steal', () => {
  const stealing = () => {
    const game = playing();
    send(game, 'HOST_STRIKE', 'HOST_STRIKE', 'HOST_STRIKE');
    return game;
  };

  it('goes to the top of the other lineup after three strikes', () => {
    const game = stealing();
    expect(phase(game)).toBe('steal');
    expect(active(game)).toBe('a1');
  });

  it('awards everything on a confirmed steal', () => {
    const game = stealing();
    send(game, reveal(1), 'HOST_CONFIRM_STEAL');
    expect(ctx(game).teams.away.score).toBe(50);
    expect(ctx(game).lastAward?.stolen).toBe(true);
    expect(phase(game)).toBe('roundReveal');
    send(game, reveal(2));
    expect(phase(game)).toBe('roundOver');
  });

  it('can be undone before it is confirmed', () => {
    const game = stealing();
    send(game, reveal(1), 'HOST_CANCEL_STEAL');
    expect(phase(game)).toBe('steal');
    expect(ctx(game).currentQuestion?.answers[1].revealed).toBe(false);
  });

  it('leaves the bank with the controlling team when it fails', () => {
    const game = stealing();
    send(game, 'HOST_STRIKE');
    expect(ctx(game).teams.home.score).toBe(30);
  });
});

describe('rounds', () => {
  it('rotates the face-off pair and multiplies later rounds', () => {
    const game = playing();
    const pairs: (string | null)[][] = [];
    const scores: number[] = [];
    send(game, reveal(1), reveal(2));
    for (let i = 0; i < 3; i++) {
      send(game, { type: 'HOST_NEXT_ROUND', question: question() });
      const { teams } = boardView(ctx(game), phase(game));
      pairs.push([teams.home.upNextId, teams.away.upNextId]);
      const before = ctx(game).teams.home.score;
      send(
        game,
        { type: 'HOST_OPEN_BUZZER' },
        { type: 'HOST_AWARD_BUZZ', teamId: 'home' },
        reveal(0),
        'HOST_PLAY',
        reveal(1),
        reveal(2),
      );
      scores.push(ctx(game).teams.home.score - before);
    }
    expect(pairs).toEqual([
      ['h2', 'a2'],
      ['h3', 'a1'],
      ['h1', 'a2'],
    ]);
    expect(scores).toEqual([60, 120, 180]);
  });

  it('survives the host dropping and ends only when told to', () => {
    const game = playing();
    send(game, { type: 'DISPLAY_PRESENCE', role: 'host', connected: false });
    expect(phase(game)).toBe('play');
    send(game, 'HOST_END_GAME');
    expect(game.getSnapshot().status).toBe('done');
  });
});

describe('fast money', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const begin = () => {
    const game = wonBy();
    send(game, {
      type: 'HOST_START_FAST_MONEY',
      questions: fmQuestions,
      playerIds: ['h1', 'h2'],
    });
    return game;
  };
  const answer = (playerId: string, questionIndex: number, text: string) =>
    ({ type: 'SUBMIT_FM_ANSWER', playerId, questionIndex, text }) as GameEvent;
  const setAndReveal = (game: Game, slots: (number | null)[]) =>
    slots.forEach((slot, questionIndex) =>
      send(
        game,
        { type: 'HOST_FM_SET_SLOT', questionIndex, slot },
        { type: 'HOST_FM_REVEAL', questionIndex },
      ),
    );

  it('only accepts players from the winning team', () => {
    const game = wonBy();
    send(game, {
      type: 'HOST_START_FAST_MONEY',
      questions: fmQuestions,
      playerIds: ['h1', 'a1'],
    });
    expect(phase(game)).toBe('fmSetup');
  });

  it('runs each clock for its own length', () => {
    const game = begin();
    send(game, 'HOST_FM_START_CLOCK');
    vi.advanceTimersByTime(29_900);
    expect(phase(game)).toBe('fmAnswering');
    vi.advanceTimersByTime(200);
    expect(phase(game)).toBe('fmReview');
    setAndReveal(game, [null, null, null, null, null]);
    send(game, 'HOST_FM_CONTINUE', 'HOST_FM_START_CLOCK');
    vi.advanceTimersByTime(34_900);
    expect(phase(game)).toBe('fmAnswering');
    vi.advanceTimersByTime(200);
    expect(phase(game)).toBe('fmReview');
  });

  it('stops the clock early once all five are answered', () => {
    const game = begin();
    send(game, 'HOST_FM_START_CLOCK', answer('h2', 0, 'wrong player'));
    for (let i = 0; i < 5; i++) send(game, answer('h1', i, 'alpha'));
    expect(phase(game)).toBe('fmReview');
    expect(ctx(game).clock).toBeNull();
  });

  it('turns away a repeat, scores matched repeats as zero, and settles', () => {
    const game = begin();
    send(game, 'HOST_FM_START_CLOCK', answer('h1', 0, 'Alpha'));
    send(game, 'HOST_FM_END_ANSWERING');
    setAndReveal(game, [0, 0, 0, 0, null]); // 160
    send(game, 'HOST_FM_CONTINUE', 'HOST_FM_START_CLOCK');
    send(game, answer('h2', 0, 'the alphas'));
    expect(sent.at(-1)).toMatchObject({ cue: 'fmDuplicate', questionIndex: 0 });
    expect(ctx(game).fastMoney?.entries[1][0].status).toBe('empty');
    send(game, 'HOST_FM_END_ANSWERING');
    setAndReveal(game, [0, 1, null, null, null]);
    expect(boardView(ctx(game), phase(game)).fastMoney?.total).toBe(185);
    send(game, 'HOST_FM_CONTINUE');
    expect(phase(game)).toBe('gameOver');
    expect(ctx(game).fastMoney?.won).toBe(false);
  });

  it('keeps the host’s choice when the judge answers late', () => {
    const game = begin();
    send(game, 'HOST_FM_START_CLOCK', answer('h1', 0, 'hmm'));
    const id = ctx(game).fastMoney!.entries[0][0].id!;
    send(
      game,
      'HOST_FM_END_ANSWERING',
      { type: 'HOST_FM_SET_SLOT', questionIndex: 0, slot: 1 },
      {
        type: 'JUDGE_RESULT',
        submissionId: id,
        suggestion: { slot: 0, source: 'ai', confidence: 'high' },
      },
    );
    expect(ctx(game).fastMoney?.entries[0][0].slot).toBe(1);
  });

  it('can start over with the same players', () => {
    const game = wonBy();
    send(game, 'HOST_SKIP_FAST_MONEY', 'HOST_PLAY_AGAIN');
    expect(phase(game)).toBe('lobby');
    expect(ctx(game).teams.home.score).toBe(0);
    expect(ctx(game).lineup.home).toEqual(HOME);
  });
});

describe('what each screen may see', () => {
  const views = (game: Game) =>
    JSON.stringify([
      boardView(ctx(game), phase(game)),
      ...[...HOME, ...AWAY].map((id) => playerView(ctx(game), phase(game), id)),
    ]);

  it('never sends unrevealed answers or suggestions to anyone but the host', () => {
    const game = playing();
    send(game, { type: 'SUBMIT_ANSWER', playerId: 'h2', text: 'guess' });
    send(game, {
      type: 'JUDGE_RESULT',
      submissionId: ctx(game).submission!.id,
      suggestion: { slot: 1, source: 'ai', confidence: 'high' },
    });
    const others = views(game);
    expect(others).toContain('first');
    expect(others).not.toContain('second');
    expect(others).not.toContain('third');
    expect(others).not.toContain('suggestion');
    const host = hostView(ctx(game), phase(game), 'ready');
    expect(JSON.stringify(host)).toContain('third');
  });

  it('hides the question until the buzzer opens', () => {
    const game = lobby();
    send(game, { type: 'HOST_START_GAME', question: question('Secret') });
    expect(views(game)).not.toContain('Secret');
    send(game, 'HOST_OPEN_BUZZER');
    expect(views(game)).toContain('Secret');
  });

  it('hides player 1’s Fast Money answers and prompts from player 2', () => {
    const game = wonBy();
    send(
      game,
      {
        type: 'HOST_START_FAST_MONEY',
        questions: fmQuestions,
        playerIds: ['h1', 'h2'],
      },
      'HOST_FM_START_CLOCK',
      {
        type: 'SUBMIT_FM_ANSWER',
        playerId: 'h1',
        questionIndex: 0,
        text: 'zebra',
      },
      'HOST_FM_END_ANSWERING',
    );
    expect(views(game)).not.toContain('zebra');
    for (let questionIndex = 0; questionIndex < 5; questionIndex++) {
      send(game, { type: 'HOST_FM_REVEAL', questionIndex });
    }
    expect(views(game)).toContain('zebra');
    send(game, 'HOST_FM_CONTINUE');
    expect(views(game)).not.toMatch(/zebra|FM0/);
    send(game, 'HOST_FM_START_CLOCK');
    expect(views(game)).not.toContain('zebra');
    const prompts = (id: string) =>
      playerView(ctx(game), phase(game), id).fastMoney;
    expect(prompts('h2')?.[0].prompt).toBe('FM0');
    expect(prompts('h1')).toBeNull();
  });
});
