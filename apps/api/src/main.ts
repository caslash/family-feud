import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import { publicUrl } from './game/room.controller';

const WEB_DIST = join(__dirname, '../../web/dist');

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // In production one server does everything, so phones need one address.
  if (existsSync(WEB_DIST)) {
    app.useStaticAssets(WEB_DIST);
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' || /^\/(api|socket\.io)\//.test(req.path)) {
        return next();
      }
      // Client-side routes such as /board and /host/ABCD.
      res.sendFile(join(WEB_DIST, 'index.html'));
    });
  }

  await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
  Logger.log(
    `Open the board on the TV: http://localhost:${process.env.PORT ?? 3000}/board`,
    'FamilyFeud',
  );
  Logger.log(`Phones join at ${publicUrl()}`, 'FamilyFeud');
}

void bootstrap();
