import { Module } from '@nestjs/common';
import { GameGateway } from './game/game.gateway';
import { GameService } from './game/game.service';
import { RoomController } from './game/room.controller';
import { JudgeService } from './judge/judge.service';
import { QuestionService } from './question/question.service';

@Module({
  controllers: [RoomController],
  providers: [GameService, GameGateway, JudgeService, QuestionService],
})
export class AppModule {}
