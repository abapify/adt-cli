/**
 * Small TypeScript AST helpers used by compatibility evidence scanning.
 */

import ts from 'typescript';

export function parseTypeScript(file: string, source: string): ts.SourceFile {
  return ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
}

const WRAPPER_EXPRESSION_KINDS = new Set([
  ts.SyntaxKind.AsExpression,
  ts.SyntaxKind.ParenthesizedExpression,
  ts.SyntaxKind.TypeAssertionExpression,
]);

export function unwrapExpression(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (WRAPPER_EXPRESSION_KINDS.has(current.kind)) {
    current = (
      current as ts.AsExpression | ts.ParenthesizedExpression | ts.TypeAssertion
    ).expression;
  }
  return current;
}

export function stringLiteralText(
  expression: ts.Expression,
): string | undefined {
  const unwrapped = unwrapExpression(expression);
  if (ts.isStringLiteral(unwrapped)) return unwrapped.text;
  if (ts.isNoSubstitutionTemplateLiteral(unwrapped)) return unwrapped.text;
  return undefined;
}

function namedVariableDeclaration(
  node: ts.Node,
  name: string,
): ts.VariableDeclaration | undefined {
  if (!ts.isVariableDeclaration(node)) return undefined;
  if (!ts.isIdentifier(node.name)) return undefined;
  if (node.name.text !== name) return undefined;
  return node.initializer ? node : undefined;
}

export function findStringVariable(
  sourceFile: ts.SourceFile,
  name: string,
): string | undefined {
  let value: string | undefined;
  const visit = (node: ts.Node): void => {
    if (value !== undefined) return;
    const declaration = namedVariableDeclaration(node, name);
    if (declaration?.initializer) {
      value = stringLiteralText(declaration.initializer);
      return;
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sourceFile, visit);
  return value;
}

export function stringExpressionValue(
  expression: ts.Expression,
  sourceFile: ts.SourceFile,
): string | undefined {
  const unwrapped = unwrapExpression(expression);
  const literal = stringLiteralText(unwrapped);
  if (literal !== undefined) return literal;
  if (!ts.isIdentifier(unwrapped)) return undefined;
  return findStringVariable(sourceFile, unwrapped.text);
}

function endpointPropertyValue(
  property: ts.ObjectLiteralElementLike,
  sourceFile: ts.SourceFile,
): string | undefined {
  if (
    ts.isShorthandPropertyAssignment(property) &&
    property.name.text === 'endpoint'
  ) {
    return findStringVariable(sourceFile, 'endpoint');
  }
  if (!ts.isPropertyAssignment(property)) return undefined;
  if (property.name.getText(sourceFile) !== 'endpoint') return undefined;
  return stringExpressionValue(property.initializer, sourceFile);
}

export function endpointFromOptions(
  expression: ts.Expression | undefined,
  sourceFile: ts.SourceFile,
): string | undefined {
  if (!expression) return undefined;
  const unwrapped = unwrapExpression(expression);
  if (!ts.isObjectLiteralExpression(unwrapped)) return undefined;
  for (const property of unwrapped.properties) {
    const endpoint = endpointPropertyValue(property, sourceFile);
    if (endpoint !== undefined) return endpoint;
  }
  return undefined;
}

export function constructorName(expression: ts.Expression | undefined): string {
  if (!expression) return '';
  const unwrapped = unwrapExpression(expression);
  return ts.isIdentifier(unwrapped) ? unwrapped.text : '';
}
