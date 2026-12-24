import {
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { ErrorCode, SessionMessage } from '@family-feud/types';
import type { Namespace, Socket } from 'socket.io';
import { GameService } from './game.service';
import { identityOf, type SocketIdentity } from './game.socket.actor';

/**
 * Decides who a socket is (room, role, seat) and nothing else. Game messages
 * are handled by the socket actor; handling them here too would run them twice.
 */
@WebSocketGateway({
  namespace: '/game',
  // Notice a phone that went to sleep within ~15 s instead of ~45 s.
  pingInterval: 10_000,
  pingTimeout: 5_000,
})
export class GameGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  io!: Namespace;

  constructor(private readonly game: GameService) {}

  afterInit(io: Namespace): void {
    this.game.attach(io);
    // Middleware runs before any 'connection' listener, so the socket actor
    // always sees a finished identity.
    io.use((socket, next) => {
      const error = this.identify(socket);
      next(error ?? undefined);
    });
  }

  handleConnection(socket: Socket): void {
    const { roomCode, role } = socket.data as SocketIdentity;
    const { session } = socket.data as { session?: SessionMessage };
    void socket.join(roomCode);
    if (session) socket.emit('SESSION', session);
    if (role === 'board') {
      socket.on('BOARD_RELEASE_HOST', (data?: { token?: unknown }) =>
        this.game.releaseHost(roomCode, data?.token),
      );
    }
    this.game.closeIfEmpty(roomCode);
    this.game.sendState(socket);
  }

  handleDisconnect(socket: Socket): void {
    const { roomCode } = identityOf(socket);
    if (roomCode) this.game.closeIfEmpty(roomCode);
  }

  private identify(socket: Socket): Error | null {
    const auth = socket.handshake.auth as Record<string, unknown>;
    const roomCode =
      typeof auth.roomCode === 'string' ? auth.roomCode.toUpperCase() : '';
    const token = typeof auth.token === 'string' ? auth.token : undefined;
    if (!this.game.getActor(roomCode)) {
      return refuse('ROOM_NOT_FOUND', `There is no room called ${roomCode}.`);
    }

    if (auth.role === 'board') {
      socket.data = { roomCode, role: 'board' };
      return null;
    }
    if (auth.role === 'host') {
      const hostToken = this.game.claimHost(roomCode, token);
      if (!hostToken) {
        return refuse('HOST_TAKEN', 'Another device is already hosting.');
      }
      socket.data = { roomCode, role: 'host', session: { token: hostToken } };
      return null;
    }
    if (auth.role === 'player') {
      const seat = this.game.claimPlayer(roomCode, token);
      if (!seat) return refuse('BAD_REQUEST', 'This room is full.');
      socket.data = {
        roomCode,
        role: 'player',
        playerId: seat.playerId,
        session: seat,
      };
      return null;
    }
    return refuse('BAD_REQUEST', 'Unknown role.');
  }
}

/** Socket.io forwards `data` to the client's connect_error handler. */
const refuse = (code: ErrorCode, message: string): Error =>
  Object.assign(new Error(message), { data: { code, message } });
