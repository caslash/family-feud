/** Deterministic answer matching: runs before, and often instead of, the LLM. */

const SMALL: Record<string, number> = Object.fromEntries(
  (
    'zero one two three four five six seven eight nine ten eleven twelve ' +
    'thirteen fourteen fifteen sixteen seventeen eighteen nineteen'
  )
    .split(' ')
    .map((word, value) => [word, value]),
);
const TENS: Record<string, number> = Object.fromEntries(
  'twenty thirty forty fifty sixty seventy eighty ninety'
    .split(' ')
    .map((word, i) => [word, (i + 2) * 10]),
);
const FILLER = new Set(
  'a an the my your his her their our some to of is it its'.split(' '),
);

const singular = (word: string): string => {
  if (word.length <= 3 || /(ss|us|is)$/.test(word)) return word;
  if (word.endsWith('ies') && word.length > 4) return word.slice(0, -3) + 'y';
  if (/(ch|sh|x|ss|zz)es$/.test(word)) return word.slice(0, -2);
  return word.endsWith('s') ? word.slice(0, -1) : word;
};

export function normalize(text: string): string {
  const words = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  const meaningful = words.filter((word) => !FILLER.has(word));
  // "It" and "The A" are odd but legal answers; never reduce them to nothing.
  return (meaningful.length > 0 ? meaningful : words).map(singular).join(' ');
}

/** The value of an answer that is only a number ("7", "$1,000", "twenty one"). */
export function numericValue(text: string): number | null {
  const compact = text.trim().replace(/[$%,\s]/g, '');
  if (/^\d+(\.\d+)?$/.test(compact)) return Number(compact);

  const words = text
    .toLowerCase()
    .trim()
    .split(/[\s-]+/);
  if (words.length === 1) {
    return SMALL[words[0]] ?? TENS[words[0]] ?? null;
  }
  if (words.length === 2 && words[0] in TENS && SMALL[words[1]] < 10) {
    return TENS[words[0]] + SMALL[words[1]];
  }
  return null;
}

/** "Island/Beach" on the board accepts either word, or the whole thing. */
const alternatives = (answer: string): string[] => [
  answer,
  ...answer.split('/').filter((part) => part.trim()),
];

export function matchesAnswer(text: string, answer: string): boolean {
  const value = numericValue(text);
  const typed = normalize(text);
  if (!typed) return false;
  return alternatives(answer).some((option) => {
    const optionValue = numericValue(option);
    if (value !== null || optionValue !== null) return value === optionValue;
    return normalize(option) === typed;
  });
}

export function exactSlot(text: string, answers: string[]): number | null {
  const slot = answers.findIndex((answer) => matchesAnswer(text, answer));
  return slot === -1 ? null : slot;
}

/**
 * True when nothing but an exact match could be right, so the LLM must not be
 * asked: a number can only ever match the same number.
 */
export const isNumberOnly = (text: string): boolean =>
  numericValue(text) !== null;

/** Is `text` a repeat of an earlier answer, or of the slot that one matched? */
export function sameAnswer(
  text: string,
  earlierText: string | null,
  earlierSlotText: string | null,
): boolean {
  return (
    (earlierText !== null && matchesAnswer(text, earlierText)) ||
    (earlierSlotText !== null && matchesAnswer(text, earlierSlotText))
  );
}
