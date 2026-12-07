import type { WriteSafetyOperationInvocation } from './policy-types';

const POSITIVE_READ_TOKENS = new Set([
  'get',
  'list',
  'read',
  'show',
  'query',
  'search',
  'describe',
  'status',
  'inspect',
  'find',
  'grep',
  'lookup',
  'discovery',
  'stat',
  'info',
  'metadata',
  'whereused',
  'log',
]);

const MUTATION_OR_DYNAMIC_TOKENS = new Set([
  'create',
  'write',
  'update',
  'upsert',
  'delete',
  'activate',
  'lock',
  'unlock',
  'release',
  'reassign',
  'publish',
  'unpublish',
  'execute',
  'run',
  'call',
  'invoke',
  'fetch',
  'repl',
  'proxy',
  'deploy',
  'checkin',
  'checkout',
  'configure',
  'set',
  'edit',
  'put',
  'post',
  'patch',
  'sync',
  'clone',
  'push',
  'pull',
  'commit',
  'import',
  'upload',
  'download',
  'export',
  'begin',
  'rollback',
  'login',
  'logout',
  'assign',
  'remove',
  'modify',
  'change',
  'insert',
  'merge',
  'clear',
  'reset',
  'purge',
  'destroy',
  'submit',
  'send',
  'drop',
  'rename',
  'move',
  'copy',
  'save',
  'persist',
  'mutate',
  'trigger',
  'start',
  'stop',
  'server',
]);

const enum OperationCharacterClass {
  Separator,
  Lower,
  Digit,
  Upper,
}

const UPPERCASE_CHARACTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWERCASE_CHARACTERS = 'abcdefghijklmnopqrstuvwxyz';
const DIGIT_CHARACTERS = '0123456789';

const characterClass = (char: string | undefined): OperationCharacterClass => {
  if (char === undefined) return OperationCharacterClass.Separator;
  if (UPPERCASE_CHARACTERS.includes(char)) return OperationCharacterClass.Upper;
  if (LOWERCASE_CHARACTERS.includes(char)) return OperationCharacterClass.Lower;
  if (DIGIT_CHARACTERS.includes(char)) return OperationCharacterClass.Digit;
  return OperationCharacterClass.Separator;
};

const CAMEL_WORD_PREVIOUS_CLASSES = new Set([
  OperationCharacterClass.Lower,
  OperationCharacterClass.Digit,
]);

const isWordStart = (
  classes: readonly OperationCharacterClass[],
  index: number,
): boolean => {
  if (classes[index] !== OperationCharacterClass.Upper) return false;
  const previous = classes[index - 1];
  if (CAMEL_WORD_PREVIOUS_CLASSES.has(previous)) return true;
  return (
    previous === OperationCharacterClass.Upper &&
    classes[index + 1] === OperationCharacterClass.Lower
  );
};

/**
 * Linear tokenization over operation text. Character classes are precomputed
 * once, so acronym boundaries do not rely on backtracking regular expressions.
 */
const tokenizeText = (text: string): readonly string[] => {
  const classes = [...text].map((char) => characterClass(char));
  const tokens: string[] = [];
  let current = '';

  const flush = (): void => {
    if (current.length > 0) tokens.push(current);
    current = '';
  };

  for (let index = 0; index < text.length; index++) {
    if (classes[index] === OperationCharacterClass.Separator) {
      flush();
      continue;
    }
    if (current.length > 0 && isWordStart(classes, index)) flush();
    current += text[index].toLowerCase();
  }
  flush();
  return tokens;
};

const lexicalTokens = (
  invocation: WriteSafetyOperationInvocation,
): readonly string[] =>
  tokenizeText(
    [invocation.operation, invocation.action]
      .filter((part): part is string => part !== undefined)
      .join(' '),
  );

/**
 * Conservative lexical fallback for operations missing from the inventory.
 * A positive shape is evidence for the fallback only; it is not proof that
 * the operation is read-only.
 */
export const hasPositiveReadShape = (
  invocation: WriteSafetyOperationInvocation,
): boolean => {
  const tokens = lexicalTokens(invocation);
  return (
    !tokens.some((token) => MUTATION_OR_DYNAMIC_TOKENS.has(token)) &&
    tokens.some((token) => POSITIVE_READ_TOKENS.has(token))
  );
};
