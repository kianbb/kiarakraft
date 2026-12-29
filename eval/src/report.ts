import { scoreDraft } from './score.js';
import type { Attempt } from './provider.js';
import type { Item } from './schema.js';

export type Result = {
  itemId: string;
  status: 'evaluated' | 'input-error' | 'budget-skipped' | 'stopped';
  attempts: Attempt[];
  score: ReturnType<typeof scoreDraft> | null;
  error: string | null;
};

function escape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\|/g, '&#124;')
    .replace(/[\\`*_~\[\]]/g, char => `&#${char.charCodeAt(0)};`)
    .replace(/\r?\n/g, '<br>');
}

function percentile(values: number[], p: number) {
  if (values.length === 0) return '—';
  const sorted = [...values].sort((a, b) => a - b);
  return `${sorted[Math.ceil(p * sorted.length) - 1]} ms`;
}

function meanCost(totals: number[]) {
  if (totals.length === 0) return '—';
  return `$${(totals.reduce((sum, value) => sum + value, 0) / totals.length).toFixed(6)}`;
}

function cost(result: Result) {
  return result.attempts.reduce(
    (sum, attempt) => sum + attempt.accountedUsd,
    0
  );
}

function percentage(numerator: number, denominator: number) {
  if (denominator === 0) return '— (0 evaluated)';
  return `${((100 * numerator) / denominator).toFixed(1)}% (${numerator}/${denominator})`;
}

function persianDraft(result: Result) {
  const attempt = result.attempts.at(-1);
  let output: Record<string, unknown> | null = attempt?.draft ?? null;
  if (!output && attempt?.rawOutput) {
    try {
      output = JSON.parse(attempt.rawOutput);
    } catch {
      // Unparseable output is retained in the JSON result.
    }
  }
  const { titleFa, descriptionFa } = output ?? {};
  const title = typeof titleFa === 'string' ? escape(titleFa) : '—';
  const description =
    typeof descriptionFa === 'string' ? escape(descriptionFa) : '—';
  const notes = [
    result.error,
    ...(result.score?.missingFacts.map(fact => `Missing ${fact}`) ?? []),
    ...(result.score?.forbiddenClaims.map(claim => `Flagged ${claim}`) ?? []),
  ].filter(Boolean);
  const body = `<span dir="rtl"><strong>${title}</strong><br>${description}</span>`;
  return notes.length ? `${body}<br>${escape(notes.join(' · '))}` : body;
}

export function makeReport({
  date,
  items,
  models,
  results,
  maxUsd,
  spentUsd,
  stopReason,
}: {
  date: string;
  items: Item[];
  models: string[];
  results: Record<string, Result[]>;
  maxUsd: number;
  spentUsd: number;
  stopReason: string | null;
}): string {
  const lines = [
    '# Persian listing draft evaluation',
    '',
    `Run ${date} · ${items.length} items · USD ${spentUsd} accounted of USD ${maxUsd} allowed`,
    '',
    stopReason ? escape(stopReason) : 'Run finished.',
    '',
    'Rates use evaluated items as the denominator. Input errors and skipped items are shown separately. Latency includes preflight and any retry. Cost uses the supplied uncached rates and includes retained reservations when usage is missing.',
    '',
    'Faithfulness uses literal reference matching, category and the model’s unsupported-claim list. Review Persian fluency, English fidelity and factual claims the matcher may miss before choosing a model.',
    '',
  ];
  for (const model of models) {
    const rows = results[model];
    const evaluated = rows.filter(row => row.score !== null);
    const valid = evaluated.filter(row => row.score?.valid);
    const faithful = evaluated.filter(row => row.score?.faithful);
    const sent = rows.filter(row =>
      row.attempts.some(attempt => attempt.generationSent)
    );
    const latencies = evaluated.map(row =>
      row.attempts.reduce((sum, attempt) => sum + attempt.latencyMs, 0)
    );
    const belowTarget = valid.filter(
      row =>
        row.attempts.every(
          attempt => !attempt.generationSent || attempt.costUsd !== null
        ) && cost(row) < 0.05
    );
    lines.push(
      `## ${escape(model)}`,
      '',
      '| Metric | Result |',
      '| --- | --- |',
      `| Schema validity | ${percentage(valid.length, evaluated.length)} |`,
      `| Faithfulness rate | ${percentage(faithful.length, evaluated.length)} |`,
      `| Mean accounted cost per item sent | ${meanCost(sent.map(cost))} |`,
      `| Mean accounted cost per valid draft | ${meanCost(valid.map(cost))} |`,
      `| Valid drafts below USD 0.05 with reported usage | ${percentage(belowTarget.length, valid.length)} |`,
      `| p50 latency | ${percentile(latencies, 0.5)} |`,
      `| p95 latency | ${percentile(latencies, 0.95)} |`,
      `| Input errors | ${rows.filter(row => row.status === 'input-error').length} |`,
      `| Skipped or stopped before drafting | ${rows.filter(row => row.score === null && row.status !== 'input-error').length} |`,
      ''
    );
  }
  lines.push('## Persian drafts by item', '');
  for (const [index, item] of items.entries()) {
    lines.push(
      `### ${escape(item.id)}`,
      '',
      `<span dir="rtl">${escape(item.sellerText)}</span>`,
      '',
      item.photos
        .map(
          photo =>
            `[Commons photo](${photo.pageUrl}) · ${escape(photo.author)} · [${escape(photo.licence)}](${photo.licenceUrl})`
        )
        .join(' · '),
      '',
      `| ${models.map(escape).join(' | ')} |`,
      `| ${models.map(() => '---').join(' | ')} |`,
      `| ${models.map(model => persianDraft(results[model][index])).join(' | ')} |`,
      ''
    );
  }
  return lines.join('\n');
}
