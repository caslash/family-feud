import type {
  ClientRole,
  Cue,
  ErrorCode,
  ErrorMessage,
} from '@family-feud/types';
import type { Namespace, Socket } from 'socket.io';
import { fromCallback } from 'xstate';
import type { GameEvent } from './game.events';
import {
  parseFastMoneyPlayers,
  parseHostEvent,
  parsePlayerEvent,
} from './game.inbound';
import type { QuestionProvider } from './game.questions';
import { FM_QUESTION_COUNT } from './game.rules';

export interface SocketActorInput {
  io: Namespace;
  roomId: string;
  questions: QuestionProvider;
}

/** Set by the gateway once it has checked who is connecting. */
export interface SocketIdentity {
  roomCode: string;
  role: ClientRole;
  playerId?: string;
}

export const identityOf = (socket: Pick<Socket, 'data'>) =>
  socket.data as Partial<SocketIdentity>;

/** xstate needs a `type` on every event, so a cue travels inside one. */
export type SocketActorEvent = { type: 'CUE' } & Cue;

/** Bridges one room's sockets and its machine, for the life of the room. */
export const socketActor = fromCallback<
  SocketActorEvent,
  SocketActorInput,
  GameEvent
>(({ input, sendBack, receive }) => {
  const { io, roomId, questions } = input;

  /** Questions this room has already seen, across every game it plays. */
  const servedIds = new Set<string>();

  const fail = (socket: Socket, code: ErrorCode, message: string) =>
    socket.emit('ERROR', { code, message } satisfies ErrorMessage);

  const pickStandard = (
    socket: Socket,
    type: 'HOST_START_GAME' | 'HOST_NEXT_ROUND' | 'HOST_SKIP_QUESTION',
  ) => {
    const picked = questions.getRandomStandard(servedIds);
    if (!picked) {
      fail(socket, 'NO_QUESTIONS', 'Every question has been used.');
      return;
    }
    servedIds.add(picked.id);
    sendBack({ type, question: picked.question });
  };

  const onHostMessage = (socket: Socket, type: string, payload: unknown) => {
    switch (type) {
      case 'HOST_START_GAME':
      case 'HOST_NEXT_ROUND':
      case 'HOST_SKIP_QUESTION':
        return pickStandard(socket, type);
      case 'HOST_START_FAST_MONEY': {
        const playerIds = parseFastMoneyPlayers(payload);
        const picks = questions.getRandomFastMoney(
          FM_QUESTION_COUNT,
          servedIds,
        );
        if (!playerIds) {
          return fail(socket, 'BAD_REQUEST', 'Pick two players first.');
        }
        if (picks.length < FM_QUESTION_COUNT) {
          return fail(
            socket,
            'NO_QUESTIONS',
            'There are not enough Fast Money questions left.',
          );
        }
        for (const { id } of picks) servedIds.add(id);
        return sendBack({
          type,
          questions: picks.map((p) => p.question),
          playerIds,
        });
      }
      default: {
        const event = parseHostEvent(type, payload);
        if (event) sendBack(event);
      }
    }
  };

  const setPresence = (identity: SocketIdentity, connected: boolean) => {
    if (identity.role === 'player') {
      sendBack({
        type: 'PLAYER_PRESENCE',
        playerId: identity.playerId!,
        connected,
      });
    } else {
      sendBack({ type: 'DISPLAY_PRESENCE', role: identity.role, connected });
    }
  };

  const onConnection = (socket: Socket) => {
    // The gateway's own connection handler runs first and fills this in.
    if (identityOf(socket).roomCode !== roomId) return;
    const identity = socket.data as SocketIdentity;

    socket.onAny((type: string, payload: unknown) => {
      if (identity.role === 'host') {
        onHostMessage(socket, type, payload);
      } else if (identity.role === 'player') {
        const event = parsePlayerEvent(type, payload, identity.playerId!);
        if (event) sendBack(event);
      }
    });

    socket.on('disconnect', () => {
      // A phone that wakes up reconnects before its old socket times out, so
      // only the last socket for a seat marks it as gone.
      const stillHere = [...io.sockets.values()].some((other) => {
        const o = identityOf(other);
        return (
          other.id !== socket.id &&
          o.roomCode === roomId &&
          o.role === identity.role &&
          o.playerId === identity.playerId
        );
      });
      if (!stillHere) setPresence(identity, false);
    });

    setPresence(identity, true);
  };

  io.on('connection', onConnection);
  receive(({ type, ...cue }) => io.to(roomId).emit(type, cue));

  return () => {
    io.off('connection', onConnection);
    io.in(roomId).disconnectSockets(true);
  };
});
