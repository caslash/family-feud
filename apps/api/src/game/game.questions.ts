import type { Question } from '@family-feud/types';

/** The id is only used to avoid repeating a question. */
export interface PickedQuestion {
  id: string;
  question: Question;
}

/** The slice of the question store the game needs. */
export interface QuestionProvider {
  getRandomStandard(excludeIds: ReadonlySet<string>): PickedQuestion | null;
  getRandomFastMoney(
    count: number,
    excludeIds: ReadonlySet<string>,
  ): PickedQuestion[];
}
