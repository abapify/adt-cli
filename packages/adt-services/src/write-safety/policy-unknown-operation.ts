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

const lexicalTokens = (
  invocation: WriteSafetyOperationInvocation,
): readonly string[] =>
  [invocation.operation, invocation.action]
    .filter((part): part is string => part !== undefined)
    .join(' ')
    .replace(/([a-z0-9])([A-Z])/gu, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/gu, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/u);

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
