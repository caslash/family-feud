import { buildPools, QuestionService } from './question.service';

describe('buildPools', () => {
  it('merges repeated answers, sorts, and drops repeats and tiny boards', () => {
    const answers = [
      { text: 'Food', points: 8 },
      { text: 'Toys', points: 10 },
      { text: 'food', points: 8 },
      { text: 'Clothes', points: 5 },
    ];
    const pools = buildPools([
      { kind: 'standard', prompt: 'Line?', answers },
      { kind: 'standard', prompt: 'line? ', answers },
      { kind: 'standard', prompt: 'Tiny', answers: answers.slice(0, 2) },
      { kind: 'fast_money', prompt: 'Quick', answers: answers.slice(0, 2) },
    ]);
    expect(pools.standard).toHaveLength(1);
    expect(
      pools.standard[0].question.answers.map((a) => [a.text, a.points]),
    ).toEqual([
      ['Food', 16],
      ['Toys', 10],
      ['Clothes', 5],
    ]);
    expect(pools.fast_money).toHaveLength(1);
  });
});

describe('QuestionService', () => {
  const service = new QuestionService();

  it('loads the shipped questions and never repeats an excluded one', () => {
    const served = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const picked = service.getRandomStandard(served)!;
      expect(served.has(picked.id)).toBe(false);
      expect(picked.question.answers.length).toBeGreaterThanOrEqual(3);
      served.add(picked.id);
    }
  });

  it('picks five different Fast Money questions', () => {
    const picks = service.getRandomFastMoney(5, new Set());
    expect(new Set(picks.map((p) => p.id)).size).toBe(5);
  });
});
