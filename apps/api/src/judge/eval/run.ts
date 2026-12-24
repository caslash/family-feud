/**
 * Scores local models on the hand-labelled cases.
 *   npm run eval:judge -w @family-feud/api -- [model ...]
 */
import { exactSlot, isNumberOnly } from '../match';
import { askModel, DEFAULT_MODEL } from '../judge.service';
import { BOARDS } from './cases';

const baseUrl = process.env.LLM_URL ?? 'http://localhost:1234/v1';
const models = process.argv.slice(2);

async function score(model: string): Promise<void> {
  const times: number[] = [];
  const mistakes: string[] = [];
  let total = 0;
  let options = { baseUrl, model, timeoutMs: 120_000 };
  for (const { prompt, answers, cases } of BOARDS) {
    const question = {
      prompt,
      answers: answers.map((text) => ({ text, points: 0, revealed: false })),
    };
    for (const [typed, expected] of cases) {
      let slot = exactSlot(typed, answers);
      let note = 'exact';
      if (slot === null && !isNumberOnly(typed)) {
        if (times.length === 0) await askModel(question, typed, options); // load
        options = { ...options, timeoutMs: 15_000 };
        const start = performance.now();
        const verdict = await askModel(question, typed, options);
        times.push(performance.now() - start);
        slot = verdict.slot;
        note = verdict.confidence;
      }
      total++;
      const got = slot === null ? null : answers[slot];
      if (got !== expected) {
        mistakes.push(`  "${typed}": wanted ${expected}, got ${got} (${note})`);
      }
    }
  }
  times.sort((a, b) => a - b);
  const at = (q: number) => Math.round(times[Math.floor(times.length * q)]);
  console.log(
    `${model}: ${total - mistakes.length}/${total} right, ` +
      `median ${at(0.5)} ms, p95 ${at(0.95)} ms, slowest ${Math.round(times.at(-1)!)} ms`,
  );
  if (mistakes.length) console.log(mistakes.join('\n'));
}

void (async () => {
  for (const model of models.length ? models : [DEFAULT_MODEL]) {
    await score(model);
  }
})();
