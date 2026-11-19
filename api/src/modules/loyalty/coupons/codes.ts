import { randomInt } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import type { CodeRule } from '#/db/schema/loyalty.ts';

/** The characters each set gives a generated code. */
const CHARACTERS: Record<CodeRule['charSet'][number], string> = {
  'A-Z': 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  'a-z': 'abcdefghijklmnopqrstuvwxyz',
  '0-9': '0123456789',
  'А-Я': 'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЫЭЮЯ',
  'а-я': 'абвгдеёжзийклмнопрстуфхцчшщыэюя',
};

const charactersOf = (rule: CodeRule) =>
  [...new Set(rule.charSet.flatMap((set) => CHARACTERS[set].split('')))].join('');

/** How many characters a code draws: the pattern's `#`s, or `codeLength`. */
const drawn = (rule: CodeRule) =>
  rule.pattern ? rule.pattern.split('').filter((char) => char === '#').length : rule.codeLength;

/**
 * Refuses a code rule that can't make codes: a pattern with characters outside its set
 * (other than `#` and `-`), or a pattern with nothing to draw.
 */
export const assertCodeRule = (rule: CodeRule) => {
  if (rule.staticCode) return;

  const allowed = new Set([...charactersOf(rule).split(''), '#', '-']);
  const stray = rule.pattern.split('').find((char) => !allowed.has(char));

  if (stray !== undefined) {
    throw new ORPCError('BAD_REQUEST', {
      message: `Invalid pattern '${rule.pattern}': '${stray}' is not in the character set (${rule.charSet.join(', ')})`,
    });
  }

  if (rule.pattern && drawn(rule) === 0) {
    throw new ORPCError('BAD_REQUEST', {
      message: `Invalid pattern '${rule.pattern}': mark each generated character with #`,
    });
  }
};

/** One code from the rule: the pattern filled in, between the prefix and the postfix. */
const generateOne = (rule: CodeRule) => {
  const characters = charactersOf(rule);
  const draw = () => characters.charAt(randomInt(characters.length));

  const body = rule.pattern
    ? rule.pattern
        .split('')
        .map((char) => (char === '#' ? draw() : char))
        .join('')
    : Array.from({ length: rule.codeLength }, draw).join('');

  return `${rule.prefix.toUpperCase()}${body}${rule.postfix.toUpperCase()}`;
};

/** How many different codes the rule can make, capped where it stops mattering. */
const capacity = (rule: CodeRule) => charactersOf(rule).length ** Math.min(drawn(rule), 12);

/**
 * `count` different codes, none of them in `taken`. A static code is the one code. Refuses a rule
 * whose codes would run out: it can't make that many different ones.
 */
export const generateCodes = (rule: CodeRule, count: number, taken: Set<string> = new Set()) => {
  if (rule.staticCode) return [rule.staticCode];

  if (capacity(rule) < (count + taken.size) * 2) {
    throw new ORPCError('BAD_REQUEST', {
      message: `${String(count)} codes of ${String(drawn(rule))} characters would repeat: make the codes longer`,
    });
  }

  const codes = new Set<string>();

  while (codes.size < count) {
    const code = generateOne(rule);

    if (!taken.has(code)) codes.add(code);
  }

  return [...codes];
};
