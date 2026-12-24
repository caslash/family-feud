import { randomInt, randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { GameView } from '@family-feud/types';
import type { Namespace, Socket } from 'socket.io';
import { type Actor, createActor } from 'xstate';
import { JudgeService } from '../judge/judge.service';
import { QuestionService } from '../question/question.service';
import { createGameMachine } from './game.machine';
import { identityOf, type SocketIdentity } from './game.socket.actor';
import { boardView, hostView, phaseOf, playerView } from './game.views';

type GameActor = Actor<ReturnType<typeof createGameMachine>>;

interface Room {
  actor: GameActor;
  /** Lets the TV free the host seat. */
  boardToken: string;
  /** Set by the first device to claim host; only that device may return. */
  hostToken: string | null;
  /** Secret token on the player's phone -> their public player id. */
  playerIds: Map<string, string>;
  /** Submission ids already handed to the judge. */
  judged: Set<number>;
  emptyTimer?: NodeJS.Timeout;
}

const MAX_ROOMS = 20;
const MAX_PLAYERS = 40;
const EMPTY_ROOM_MS = 10 * 60_000;
// No vowels or look-alikes: easy to read off a TV, and never spells a word.
const CODE_LETTERS = 'BCDFGHJKMNPQRTVWXZ';
const CODE_LENGTH = 4;

/** Owns every running room: its machine, its seats, and what clients see. */
@Injectable()
export class GameService {
  private readonly logger = new Logger(GameService.name);
  private readonly rooms = new Map<string, Room>();
  private io!: Namespace;

  constructor(
    private readonly questions: QuestionService,
    private readonly judge: JudgeService,
  ) {
    this.judge.onStatusChange = () => {
      for (const roomCode of this.rooms.keys()) this.broadcast(roomCode);
    };
  }

  attach(io: Namespace): void {
    this.io = io;
  }

  createRoom(): { roomCode: string; boardToken: string } {
    if (this.rooms.size >= MAX_ROOMS) throw new Error('Too many open rooms');
    let roomCode: string;
    do {
      roomCode = Array.from(
        { length: CODE_LENGTH },
        () => CODE_LETTERS[randomInt(CODE_LETTERS.length)],
      ).join('');
    } while (this.rooms.has(roomCode));

    const actor = createActor(
      createGameMachine({
        io: this.io,
        roomId: roomCode,
        questions: this.questions,
      }),
    );
    const boardToken = randomUUID();
    this.rooms.set(roomCode, {
      actor,
      boardToken,
      hostToken: null,
      playerIds: new Map(),
      judged: new Set(),
    });
    actor.subscribe((snapshot) => {
      this.broadcast(roomCode);
      if (snapshot.status === 'done') this.destroyRoom(roomCode);
      else this.judgeNewAnswers(roomCode);
    });
    actor.start();
    this.closeIfEmpty(roomCode);
    this.logger.log(`Room ${roomCode} opened`);
    return { roomCode, boardToken };
  }

  getActor(roomCode: string): GameActor | undefined {
    return this.rooms.get(roomCode)?.actor;
  }

  destroyRoom(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    this.rooms.delete(roomCode);
    clearTimeout(room.emptyTimer);
    room.actor.stop();
    this.logger.log(`Room ${roomCode} closed`);
  }

  /** Returns the host's secret, or null if another device holds the seat. */
  claimHost(roomCode: string, token: string | undefined): string | null {
    const room = this.rooms.get(roomCode);
    if (!room) return null;
    if (room.hostToken !== null) {
      return token === room.hostToken ? room.hostToken : null;
    }
    room.hostToken = randomUUID();
    return room.hostToken;
  }

  claimPlayer(
    roomCode: string,
    token: string | undefined,
  ): { token: string; playerId: string } | null {
    const room = this.rooms.get(roomCode);
    if (!room) return null;
    const known = token && room.playerIds.get(token);
    if (known) return { token, playerId: known };
    if (room.playerIds.size >= MAX_PLAYERS) return null;
    const seat = {
      token: randomUUID(),
      playerId: `p${room.playerIds.size + 1}`,
    };
    room.playerIds.set(seat.token, seat.playerId);
    return seat;
  }

  /** Called from the TV when the host's device is lost or dead. */
  releaseHost(roomCode: string, boardToken: unknown): boolean {
    const room = this.rooms.get(roomCode);
    if (!room || boardToken !== room.boardToken) return false;
    room.hostToken = null;
    for (const socket of this.socketsIn(roomCode)) {
      if (identityOf(socket).role === 'host') socket.disconnect(true);
    }
    return true;
  }

  /** Gives an abandoned room a grace period before closing it. */
  closeIfEmpty(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    clearTimeout(room.emptyTimer);
    if (this.socketsIn(roomCode).length > 0) return;
    room.emptyTimer = setTimeout(
      () => this.destroyRoom(roomCode),
      EMPTY_ROOM_MS,
    );
    room.emptyTimer.unref();
  }

  sendState(socket: Socket): void {
    const { roomCode, role, playerId } = socket.data as SocketIdentity;
    const snapshot = this.rooms.get(roomCode)?.actor.getSnapshot();
    if (!snapshot) return;
    const { context } = snapshot;
    const phase = phaseOf(snapshot.value);
    const view: GameView =
      role === 'host'
        ? hostView(context, phase, this.judge.status)
        : role === 'board'
          ? boardView(context, phase)
          : playerView(context, phase, playerId ?? '');
    socket.emit('STATE', view);
  }

  private socketsIn(roomCode: string): Socket[] {
    return [...this.io.sockets.values()].filter(
      (socket) => identityOf(socket).roomCode === roomCode,
    );
  }

  private broadcast(roomCode: string): void {
    for (const socket of this.socketsIn(roomCode)) this.sendState(socket);
  }

  private judgeNewAnswers(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    const { submission, currentQuestion, fastMoney } =
      room.actor.getSnapshot().context;

    const ask = (
      id: number,
      question: Parameters<JudgeService['judge']>[0],
      text: string,
    ) => {
      if (room.judged.has(id)) return;
      room.judged.add(id);
      void this.judge.judge(question, text).then((suggestion) =>
        room.actor.send({
          type: 'JUDGE_RESULT',
          submissionId: id,
          suggestion,
        }),
      );
    };

    if (submission?.status === 'judging' && currentQuestion) {
      ask(submission.id, currentQuestion, submission.text);
    }
    fastMoney?.entries[fastMoney.turn].forEach((entry, i) => {
      if (entry.status === 'judging' && entry.id !== null && entry.text) {
        ask(entry.id, fastMoney.questions[i], entry.text);
      }
    });
  }
}
