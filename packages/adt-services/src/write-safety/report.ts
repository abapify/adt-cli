import { WRITE_SAFETY_MUTATION_INVENTORY } from './inventory';
import type {
  WriteSafetyMutationInventory,
  WriteSafetyRiskClass,
} from './types';

function bindingSummary(
  binding: WriteSafetyMutationInventory['entries'][number]['surfaceBindings'][number],
): string {
  const actionSuffix = binding.action ? `#${binding.action}` : '';
  return `${binding.surface}:${binding.operation}${actionSuffix}`;
}

function surfaceSummary(
  entry: WriteSafetyMutationInventory['entries'][number],
): string {
  return entry.surfaceBindings.map(bindingSummary).join(', ');
}

function sideEffectsSummary(
  entry: WriteSafetyMutationInventory['entries'][number],
): string {
  if (entry.sideEffects.length === 0) return 'none';
  return entry.sideEffects.map((effect) => `\`${effect}\``).join(', ');
}

/** Render a compact deterministic Markdown report for humans reviewing the artifact. */
export function renderWriteSafetyInventoryReport(
  inventory: WriteSafetyMutationInventory = WRITE_SAFETY_MUTATION_INVENTORY,
): string {
  const counts = new Map<WriteSafetyRiskClass, number>();
  for (const entry of inventory.entries) {
    counts.set(entry.riskClass, (counts.get(entry.riskClass) ?? 0) + 1);
  }

  const lines = [
    '# Write-safety mutation inventory',
    '',
    `Schema: \`${inventory.schemaVersion}\``,
    `Derivation: \`${inventory.derivation.method}\``,
    '',
    '## Risk-class counts',
    '',
    ...inventory.riskClasses.map(
      (riskClass) => `- \`${riskClass}\`: ${counts.get(riskClass) ?? 0}`,
    ),
    '',
    '## Entries',
    '',
  ];

  for (const entry of inventory.entries) {
    lines.push(
      `### \`${entry.id}\``,
      '',
      `- Title: ${entry.title}`,
      `- Risk: \`${entry.riskClass}\`; mutation: \`${entry.mutationKind}\`; confidence: \`${entry.confidence}\``,
      `- Surfaces: ${surfaceSummary(entry)}`,
      `- Relevance: object=\`${entry.objectRelevance}\`, package=\`${entry.packageRelevance}\`, transport=\`${entry.transportRelevance}\``,
      `- Side effects: ${sideEffectsSummary(entry)}`,
    );
    if (entry.inputDependent) {
      lines.push(`- Input-dependent: ${entry.inputDependent}`);
    }
    if (entry.notes) {
      lines.push(`- Notes: ${entry.notes}`);
    }
    lines.push('');
  }

  lines.push('## Derivation boundary', '');
  for (const boundary of inventory.derivation.boundary) {
    lines.push(`- ${boundary}`);
  }
  lines.push('');
  return lines.join('\n');
}
