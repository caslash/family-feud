import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { Question } from '@family-feud/types';
import type { PickedQuestion, QuestionProvider } from '../game/game.questions';

export interface SeedQuestion {
  kind: 'standard' | 'fast_money';
  prompt: string;
  answers: { text: string; points: number }[];
}

/** A one- or two-answer board is over before it starts. */
const MIN_BOARD_ANSWERS = 3;

/** Cleans up one spreadsheet row: repeated answers merged, best answer first. */
function toQuestion(seed: SeedQuestion): Question {
  const merged = new Map<string, { text: string; points: number }>();
  for (const { text, points } of seed.answers) {
    const key = text.toLowerCase().trim();
    const existing = merged.get(key);
    if (existing) existing.points += points;
    else merged.set(key, { text: text.trim(), points });
  }
  return {
    prompt: seed.prompt.trim(),
    answers: [...merged.values()]
      .sort((a, b) => b.points - a.points)
      .map((answer) => ({ ...answer, revealed: false })),
  };
}

export function buildPools(
  seed: SeedQuestion[],
): Record<SeedQuestion['kind'], PickedQuestion[]> {
  const pools = {
    standard: [] as PickedQuestion[],
    fast_money: [] as PickedQuestion[],
  };
  const seen = new Set<string>();
  seed.forEach((row, index) => {
    const question = toQuestion(row);
    const key = `${row.kind}:${question.prompt.toLowerCase()}`;
    if (seen.has(key)) return;
    if (
      row.kind === 'standard' &&
      question.answers.length < MIN_BOARD_ANSWERS
    ) {
      return;
    }
    seen.add(key);
    pools[row.kind].push({ id: String(index), question });
  });
  return pools;
}

@Injectable()
export class QuestionService implements QuestionProvider {
  private readonly pools = buildPools(
    JSON.parse(
      readFileSync(join(__dirname, '../seed/questions.seed.json'), 'utf8'),
    ) as SeedQuestion[],
  );

  getRandomStandard(excludeIds: ReadonlySet<string>): PickedQuestion | null {
    return this.pick(this.pools.standard, 1, excludeIds)[0] ?? null;
  }

  getRandomFastMoney(
    count: number,
    excludeIds: ReadonlySet<string>,
  ): PickedQuestion[] {
    return this.pick(this.pools.fast_money, count, excludeIds);
  }

  private pick(
    pool: PickedQuestion[],
    count: number,
    excludeIds: ReadonlySet<string>,
  ): PickedQuestion[] {
    const available = pool.filter(({ id }) => !excludeIds.has(id));
    const picks: PickedQuestion[] = [];
    while (picks.length < count && available.length > 0) {
      const index = Math.floor(Math.random() * available.length);
      picks.push(...available.splice(index, 1));
    }
    return picks;
  }
}
