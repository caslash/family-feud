import { networkInterfaces } from 'node:os';
import {
  Controller,
  Get,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import { GameService } from './game.service';

/** Best guess at the address phones on the same Wi-Fi can reach. */
export function publicUrl(): string {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '');
  const interfaces = networkInterfaces();
  // en0 is Wi-Fi on a MacBook. Then any other real adapter; VPNs, bridges and
  // virtual machines use other prefixes and are not reachable from a phone.
  const names = Object.keys(interfaces)
    .filter((name) => /^(en|eth|wl)/.test(name))
    .sort();
  const address = names
    .flatMap((name) => interfaces[name] ?? [])
    .find(
      (a) =>
        a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'),
    )?.address;
  return `http://${address ?? 'localhost'}:${process.env.PORT ?? 3000}`;
}

@Controller('api')
export class RoomController {
  constructor(private readonly game: GameService) {}

  @Post('rooms')
  createRoom() {
    try {
      return this.game.createRoom();
    } catch (error) {
      throw new ServiceUnavailableException((error as Error).message);
    }
  }

  @Get('info')
  info() {
    return { publicUrl: publicUrl() };
  }
}
