import type { Question } from '@family-feud/types';
import { JudgeService } from './judge.service';
import { exactSlot, isNumberOnly, numericValue, sameAnswer } from './match';

const question: Question = {
  prompt: 'Name a pet',
  answers: ['Dog', 'Cat', 'Fish'].map((text) => ({
    text,
    points: 10,
    revealed: false,
  })),
};

describe('exact matching', () => {
  it.each([
    ['the DOGS!', 'Dog'],
    ['christmas', 'Christmas'],
    ['berries', 'Berry'],
    ['wrap', 'Wrap It'],
    ['beach', 'Island/Beach'],
    ['island', 'Island/Beach'],
    ['gentlemans club', 'Gentleman’s Club'],
    ['crème brulee', 'Creme Brulee'],
    ['seven', '7'],
    ['twenty-one', '21'],
    ['1000', '$1,000'],
  ])('%s matches %s', (text, answer) => {
    expect(exactSlot(text, ['zzz', answer])).toBe(1);
  });

  it.each([
    ['8', '9'],
    ['1', '10'],
    ['7', '7 Up'],
    ['treat', 'Trick or Treat'],
    ['!!!', 'Dog'],
  ])('%s does not match %s', (text, answer) => {
    expect(exactSlot(text, [answer])).toBeNull();
  });

  it('knows what is only a number', () => {
    expect(numericValue('eighty eight')).toBe(88);
    expect(isNumberOnly('forty')).toBe(true);
    expect(isNumberOnly('two dogs')).toBe(false);
  });

  it('spots a repeat by wording or by the slot it matched', () => {
    expect(sameAnswer('dogs', 'dog', null)).toBe(true);
    expect(sameAnswer('dog', 'puppy', 'Dog')).toBe(true);
    expect(sameAnswer('cat', 'puppy', 'Dog')).toBe(false);
    expect(sameAnswer('cat', null, null)).toBe(false);
  });
});

describe('JudgeService', () => {
  const reply = (content: string) =>
    Promise.resolve(
      new Response(JSON.stringify({ choices: [{ message: { content } }] })),
    );
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => void vi.unstubAllGlobals());

  const ready = async () => {
    fetchMock.mockImplementationOnce(() =>
      reply('{"closest":1,"relation":"same"}'),
    );
    const judge = new JudgeService();
    judge.onModuleInit();
    await vi.waitFor(() => expect(judge.status).toBe('ready'));
    fetchMock.mockClear();
    return judge;
  };

  it('does not ask the model about exact matches or numbers', async () => {
    const judge = await ready();
    expect((await judge.judge(question, 'cats')).slot).toBe(1);
    expect((await judge.judge(question, '12')).slot).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('turns the model’s 1-based answer into a slot', async () => {
    const judge = await ready();
    fetchMock.mockImplementationOnce(() =>
      reply('{"closest":3,"relation":"example"}'),
    );
    expect(await judge.judge(question, 'guppy')).toEqual({
      slot: 2,
      source: 'ai',
      confidence: 'low',
    });
    fetchMock.mockImplementationOnce(() =>
      reply('{"closest":2,"relation":"sibling"}'),
    );
    expect(await judge.judge(question, 'rock')).toMatchObject({
      slot: null,
      source: 'ai',
    });
  });

  it.each(['{"closest":9,"relation":"same"}', 'not json', '{}'])(
    'gives no opinion when the model replies %s',
    async (content) => {
      const judge = await ready();
      fetchMock.mockImplementation(() => reply(content));
      expect(await judge.judge(question, 'guppy')).toMatchObject({
        slot: null,
        source: 'none',
      });
    },
  );

  it('goes offline when the server is gone, but still matches exactly', async () => {
    const judge = await ready();
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    expect((await judge.judge(question, 'guppy')).source).toBe('none');
    await vi.waitFor(() => expect(judge.status).toBe('offline'));
    expect((await judge.judge(question, 'dog')).slot).toBe(0);
  });
});
