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

const isAsciiUpper = (char: string | undefined): boolean =>
  char !== undefined && char >= 'A' && char <= 'Z';
const isAsciiLowerOrDigit = (char: string | undefined): boolean =>
  char !== undefined &&
  ((char >= 'a' && char <= 'z') || (char >= '0' && char <= '9'));
const isAsciiAlphaNumeric = (char: string | undefined): boolean =>
  isAsciiUpper(char) || isAsciiLowerOrDigit(char);

/**
 * Linear tokenization over operation text. The acronym-word boundary is based
 * on the next character instead of a backtracking uppercase-run regex.
 */
const tokenizeText = (text: string): readonly string[] => {
  const tokens: string[] = [];
  let current = '';

  const flush = (): void => {
    if (current.length > 0) tokens.push(current);
    current = '';
  };

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (!isAsciiAlphaNumeric(char)) {
      flush();
      continue;
    }

    const previous = text[index - 1];
    const next = text[index + 1];
    const startsCamelWord =
      isAsciiUpper(char) && isAsciiLowerOrDigit(previous) && current.length > 0;
    const startsAcronymWord =
      isAsciiUpper(char) &&
      isAsciiUpper(previous) &&
      next !== undefined &&
      next >= 'a' &&
      next <= 'z';
    if (startsCamelWord || startsAcronymWord) flush();
    current += char.toLowerCase();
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
