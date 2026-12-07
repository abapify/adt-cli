/**
 * ADK object-registration scanner. The scan uses the TypeScript AST because
 * registrations and model methods are syntax, not line-oriented text.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import {
  constructorName,
  endpointFromOptions,
  parseTypeScript,
  stringExpressionValue,
} from './compatibility-ast';

export interface AdkModelFacts {
  readonly found: boolean;
  readonly base: string;
  readonly hasLoad: boolean;
  readonly hasStaticGet: boolean;
  readonly hasStaticCreate: boolean;
  readonly hasStaticDelete: boolean;
  readonly hasSaveMainSource: boolean;
  readonly hasActivate: boolean;
  readonly writeIsReadOnly: boolean;
  readonly saveIsReadOnly: boolean;
  readonly activateIsReadOnly: boolean;
}

export interface AdkScanRow {
  readonly type: string;
  readonly kind: string;
  readonly constructorName: string;
  readonly endpoint?: string;
  readonly file: string;
  readonly facts: AdkModelFacts;
}

type MutableModelFacts = {
  -readonly [K in keyof AdkModelFacts]: AdkModelFacts[K];
};

function walkFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = join(dir, entry.name);
    return entry.isDirectory() ? walkFiles(file) : [file];
  });
}

function emptyModelFacts(): MutableModelFacts {
  return {
    found: false,
    base: '',
    hasLoad: false,
    hasStaticGet: false,
    hasStaticCreate: false,
    hasStaticDelete: false,
    hasSaveMainSource: false,
    hasActivate: false,
    writeIsReadOnly: false,
    saveIsReadOnly: false,
    activateIsReadOnly: false,
  };
}

function methodName(member: ts.ClassElement): string {
  if (!ts.isMethodDeclaration(member)) return '';
  if (ts.isIdentifier(member.name)) return member.name.text;
  if (ts.isStringLiteral(member.name)) return member.name.text;
  return '';
}

function throwsReadOnlyUnsupported(member: ts.ClassElement): boolean {
  if (!ts.isMethodDeclaration(member)) return false;
  return member.body?.getText().includes('readOnlyUnsupported()') ?? false;
}

function isStaticMethod(member: ts.ClassElement): boolean {
  if (!ts.isMethodDeclaration(member)) return false;
  return (
    member.modifiers?.some(
      (modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword,
    ) ?? false
  );
}

function applyInstanceMethodFacts(
  facts: MutableModelFacts,
  name: string,
): void {
  if (name === 'load') facts.hasLoad = true;
  if (name === 'saveMainSource') facts.hasSaveMainSource = true;
  if (name === 'activate') facts.hasActivate = true;
}

function applyStaticMethodFacts(facts: MutableModelFacts, name: string): void {
  if (name === 'get') facts.hasStaticGet = true;
  if (name === 'create') facts.hasStaticCreate = true;
  if (name === 'delete') facts.hasStaticDelete = true;
}

const EXPLICIT_WRITE_METHODS = new Set([
  'save',
  'saveMainSource',
  'setSource',
  'write',
]);

function applyReadOnlyFacts(
  facts: MutableModelFacts,
  name: string,
  readOnly: boolean,
): void {
  if (!readOnly) return;
  if (EXPLICIT_WRITE_METHODS.has(name)) facts.writeIsReadOnly = true;
  if (name === 'save') facts.saveIsReadOnly = true;
  if (name === 'activate') facts.activateIsReadOnly = true;
}

function applyMethodFacts(
  facts: MutableModelFacts,
  member: ts.ClassElement,
): void {
  const name = methodName(member);
  if (name === '') return;
  if (isStaticMethod(member)) applyStaticMethodFacts(facts, name);
  else applyInstanceMethodFacts(facts, name);
  applyReadOnlyFacts(facts, name, throwsReadOnlyUnsupported(member));
}

function readBaseClass(
  node: ts.ClassDeclaration,
  sourceFile: ts.SourceFile,
): string {
  const heritage = node.heritageClauses?.[0]?.types[0];
  return heritage?.expression.getText(sourceFile) ?? '';
}

function isNamedClass(
  node: ts.Node,
  className: string,
): node is ts.ClassDeclaration {
  if (!ts.isClassDeclaration(node)) return false;
  return node.name?.text === className;
}

function applyClassFacts(
  facts: MutableModelFacts,
  node: ts.ClassDeclaration,
  sourceFile: ts.SourceFile,
): void {
  facts.found = true;
  facts.base = readBaseClass(node, sourceFile);
  for (const member of node.members) {
    applyMethodFacts(facts, member);
  }
}

function readModelFacts(
  sourceFile: ts.SourceFile,
  className: string,
): AdkModelFacts {
  const facts = emptyModelFacts();
  const visit = (node: ts.Node): void => {
    if (isNamedClass(node, className)) {
      applyClassFacts(facts, node, sourceFile);
      return;
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sourceFile, visit);
  return facts;
}

function isRegistrationCall(node: ts.Node): node is ts.CallExpression {
  if (!ts.isCallExpression(node)) return false;
  if (!ts.isIdentifier(node.expression)) return false;
  return node.expression.text === 'registerObjectType';
}

function registrationRow(
  node: ts.CallExpression,
  sourceFile: ts.SourceFile,
  file: string,
): AdkScanRow | undefined {
  const [typeArgument, kindArgument, constructorArgument, optionsArgument] =
    node.arguments;
  const type = typeArgument
    ? stringExpressionValue(typeArgument, sourceFile)
    : undefined;
  const modelName = constructorName(constructorArgument);
  if (!type) return undefined;
  if (!modelName) return undefined;
  return {
    type: type.toUpperCase(),
    kind: kindArgument?.getText(sourceFile).trim() ?? '',
    constructorName: modelName,
    endpoint: endpointFromOptions(optionsArgument, sourceFile),
    file,
    facts: readModelFacts(sourceFile, modelName),
  };
}

function registrationsInFile(input: {
  readonly fileName: string;
  readonly file: string;
}): AdkScanRow[] {
  const sourceFile = parseTypeScript(
    input.fileName,
    readFileSync(input.fileName, 'utf8'),
  );
  const rows: AdkScanRow[] = [];
  const visit = (node: ts.Node): void => {
    if (isRegistrationCall(node)) {
      const row = registrationRow(node, sourceFile, input.file);
      if (row) rows.push(row);
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sourceFile, visit);
  return rows;
}

export function scanAdkRegistrations(root: string): readonly AdkScanRow[] {
  const objectsDir = join(root, 'packages/adk/src/objects');
  const rows = walkFiles(objectsDir)
    .filter((name) => name.endsWith('.ts'))
    .flatMap((fileName) =>
      registrationsInFile({ fileName, file: relative(root, fileName) }),
    );
  return rows.sort((a, b) => a.type.localeCompare(b.type));
}
