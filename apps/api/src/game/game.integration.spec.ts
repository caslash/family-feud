import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type {
  BoardView,
  Cue,
  ErrorMessage,
  HostView,
  PlayerView,
  SessionMessage,
} from '@family-feud/types';
import { io, type Socket } from 'socket.io-client';
import { AppModule } from '../app.module';
import { JudgeService } from '../judge/judge.service';
import { GameService } from './game.service';

/** Plays through the real server with real sockets; only the LLM is faked. */

let app: INestApplication;
let url: string;
const sockets: Socket[] = [];

class Client<View extends { phase: string }> {
  view!: View;
  session?: SessionMessage;
  cues: Cue[] = [];
  error?: ErrorMessage;
  readonly socket: Socket;

  constructor(auth: Record<string, unknown>) {
    this.socket = io(`${url}/game`, {
      auth,
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
    });
    sockets.push(this.socket);
    this.socket.on('STATE', (view: View) => (this.view = view));
    this.socket.on('SESSION', (s: SessionMessage) => (this.session = s));
    this.socket.on('CUE', (cue: Cue) => this.cues.push(cue));
    this.socket.on('connect_error', (e) => {
      this.error = (e as Error & { data?: ErrorMessage }).data;
    });
  }
  send(type: string, data?: object) {
    // Hosts often send no payload at all; that must work too.
    if (data) this.socket.emit(type, data);
    else this.socket.emit(type);
  }
  async until(check: (view: View) => unknown): Promise<View> {
    await vi.waitFor(
      () => {
        if (!this.view || !check(this.view)) {
          throw new Error(`Stuck in ${this.view?.phase}`);
        }
      },
      { timeout: 2000, interval: 5 },
    );
    return this.view;
  }
}

beforeAll(async () => {
  vi.stubGlobal('fetch', async () => {
    await Promise.resolve();
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: '{"closest":1,"relation":"same"}' } }],
      }),
    );
  });
  app = await NestFactory.create(AppModule, { logger: false });
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl();
  await vi.waitFor(() => expect(app.get(JudgeService).status).toBe('ready'));
});
afterEach(() => sockets.splice(0).forEach((s) => s.disconnect()));
afterAll(async () => {
  await app.close();
  vi.unstubAllGlobals();
});

async function openRoom() {
  // fetch is stubbed for the LLM, so ask the service the way the route does.
  const { roomCode, boardToken } = app.get(GameService).createRoom();
  const board = new Client<BoardView>({ roomCode, role: 'board' });
  const host = new Client<HostView>({ roomCode, role: 'host' });
  // One at a time, because the lineup follows the order people join in.
  const players: Client<PlayerView>[] = [];
  for (const teamId of ['home', 'home', 'away', 'away'] as const) {
    const player = new Client<PlayerView>({ roomCode, role: 'player' });
    await player.until(() => true);
    player.send('JOIN', { name: `P${players.length}`, teamId });
    await player.until((v) => v.me);
    players.push(player);
  }
  await host.until((v) => v.canStart && v.boardConnected);
  await board.until((v) => v.teams.away.players.length === 2);
  return { roomCode, boardToken, board, host, players };
}
type Table = Awaited<ReturnType<typeof openRoom>>;

const active = ({ players }: Table) =>
  players.find((p) => p.view.canAnswer || p.view.submittedText !== null);

/** Opens the buzzer and has the home player win with the top answer. */
async function winFaceoff(table: Table) {
  const { host, players } = table;
  host.send('HOST_OPEN_BUZZER');
  await vi.waitFor(() =>
    expect(players.some((p) => p.view.canBuzz)).toBe(true),
  );
  const buzzer = players.slice(0, 2).find((p) => p.view.canBuzz)!;
  buzzer.send('BUZZ');
  await buzzer.until((v) => v.canAnswer);
  host.send('HOST_REVEAL_ANSWER', { slotIndex: 0 });
  await buzzer.until((v) => v.canDecide);
  buzzer.send('PLAY');
  await host.until((v) => v.phase === 'play');
}

describe('a whole game over real sockets', () => {
  it('plays rounds, a steal and Fast Money to the end', async () => {
    const table = await openRoom();
    const { host, board, players } = table;
    host.send('HOST_SET_SETTINGS', { targetScore: 50 });
    await host.until((v) => v.settings.targetScore === 50);
    host.send('HOST_START_GAME');
    await host.until((v) => v.phase === 'faceoffReady');
    await winFaceoff(table);

    // A typed answer reaches the host with the judge's suggestion.
    await vi.waitFor(() => expect(active(table)).toBeDefined());
    active(table)!.send('SUBMIT_ANSWER', { text: 'something obscure' });
    await host.until((v) => v.submission?.status === 'judged');
    expect(host.view.submission).toMatchObject({
      text: 'something obscure',
      suggestion: { slot: 0, source: 'ai' },
    });
    await board.until((v) => v.submission?.text === 'something obscure');
    expect(JSON.stringify(board.view)).not.toContain('suggestion');

    for (let strikes = 1; strikes <= 3; strikes++) host.send('HOST_STRIKE');
    await host.until((v) => v.phase === 'steal');
    expect(board.cues.filter((c) => c.cue === 'strike')).toHaveLength(3);
    expect(players[2].view.canAnswer).toBe(true);
    host.send('HOST_REVEAL_ANSWER', { slotIndex: 1 });
    host.send('HOST_CONFIRM_STEAL');
    await host.until((v) => v.teams.away.score > 0);

    // Keep playing until somebody reaches the target.
    for (let round = 0; round < 6 && host.view.phase !== 'fmSetup'; round++) {
      host.view.question!.answers.forEach((_, slotIndex) =>
        host.send('HOST_REVEAL_ANSWER', { slotIndex }),
      );
      await host.until((v) => ['roundOver', 'fmSetup'].includes(v.phase));
      if (
        host.view.teams[host.view.winner ?? 'home'].score >= 50 &&
        host.view.winner
      )
        break;
      host.send('HOST_NEXT_ROUND');
      await host.until((v) => v.phase === 'faceoffReady');
      await winFaceoff(table);
    }
    expect(host.view.phase).toBe('fmSetup');

    const winners = host.view.teams[host.view.winner!].players.map((p) => p.id);
    host.send('HOST_START_FAST_MONEY', { playerIds: winners });
    for (const [turn, id] of winners.entries()) {
      const player = players.find((p) => p.view.me?.id === id)!;
      await host.until((v) => v.phase === 'fmReady');
      host.send('HOST_FM_START_CLOCK');
      await player.until((v) => v.fastMoney);
      expect(player.view.clock!.remainingMs).toBeGreaterThan(25_000);
      for (let q = 0; q < 5; q++) {
        player.send('SUBMIT_FM_ANSWER', {
          questionIndex: q,
          text: `thing ${'abcde'[q]} ${'xy'[turn]}`,
        });
      }
      await host.until(
        (v) =>
          v.phase === 'fmReview' &&
          v.fastMoney?.entries[turn].every((e) => !e.judging),
      );
      for (let questionIndex = 0; questionIndex < 5; questionIndex++) {
        host.send('HOST_FM_REVEAL', { questionIndex });
      }
      host.send('HOST_FM_CONTINUE');
      await host.until((v) => v.phase !== 'fmReview');
      if (host.view.phase === 'gameOver') break;
    }
    await board.until((v) => v.phase === 'gameOver');
    host.send('HOST_END_GAME');
    await vi.waitFor(() => expect(board.socket.connected).toBe(false));
  });
});

describe('seats', () => {
  it('lets only one device host, and that device come back', async () => {
    const { roomCode, host, board, boardToken } = await openRoom();
    const intruder = new Client<HostView>({ roomCode, role: 'host' });
    await vi.waitFor(() => expect(intruder.error?.code).toBe('HOST_TAKEN'));

    const { token } = host.session!;
    host.socket.disconnect();
    await board.until((v) => !v.hostConnected);
    const back = new Client<HostView>({ roomCode, role: 'host', token });
    await back.until((v) => v.hostConnected);

    board.send('BOARD_RELEASE_HOST', { token: 'wrong' });
    board.send('BOARD_RELEASE_HOST', { token: boardToken });
    await vi.waitFor(() => expect(back.socket.connected).toBe(false));
    const next = new Client<HostView>({ roomCode, role: 'host' });
    await next.until((v) => v.hostConnected);
  });

  it('gives a returning player their seat, even before the old socket drops', async () => {
    const { roomCode, host, players } = await openRoom();
    const { token, playerId } = players[0].session!;
    const back = new Client<PlayerView>({ roomCode, role: 'player', token });
    await back.until((v) => v.me?.id === playerId);
    players[0].socket.disconnect();
    await new Promise((resolve) => setTimeout(resolve, 100));
    const seat = (v: HostView) =>
      v.teams.home.players.find((p) => p.id === playerId);
    expect(seat(host.view)).toMatchObject({ name: 'P0', connected: true });
    back.socket.disconnect();
    await host.until((v) => seat(v)?.connected === false);
  });

  it('ignores host commands from players and boards', async () => {
    const { host, board, players } = await openRoom();
    players[0].send('HOST_START_GAME');
    players[0].send('HOST_END_GAME');
    board.send('HOST_START_GAME');
    players[0].send('JOIN', { name: 'Still here', teamId: 'home' });
    await host.until((v) => v.teams.home.players[0].name === 'Still here');
    expect(host.view.phase).toBe('lobby');
  });

  it('explains when a room does not exist', async () => {
    const lost = new Client<PlayerView>({ roomCode: 'NOPE', role: 'player' });
    await vi.waitFor(() => expect(lost.error?.code).toBe('ROOM_NOT_FOUND'));
  });
});
