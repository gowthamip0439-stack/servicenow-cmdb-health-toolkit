'use strict';

const { RULES } = require('./rules');

const SEVERITY_WEIGHT = { high: 3, medium: 2, low: 1 };

/**
 * Run all (or selected) health rules and compute a 0-100 score per dimension.
 *
 * @param {object} input
 * @param {object[]} input.cis            CI records (sys_id, name, sys_class_name, ...)
 * @param {object[]} input.relationships  cmdb_rel_ci records (sys_id, parent, child, type)
 * @param {object}   [options]
 * @param {Date}     [options.now]        reference time (injectable for tests)
 * @param {string[]} [options.rules]      subset of rule names to run
 * @param {number}   [options.staleAfterDays]
 */
function runHealthCheck(input, options = {}) {
  if (!input || !Array.isArray(input.cis) || !Array.isArray(input.relationships)) {
    throw new TypeError('input must contain "cis" and "relationships" arrays');
  }
  const ctx = {
    cis: input.cis,
    relationships: input.relationships,
    now: options.now || new Date(),
    options,
  };
  const selected = options.rules || Object.keys(RULES);
  const unknown = selected.filter((r) => !RULES[r]);
  if (unknown.length) throw new Error(`Unknown rule(s): ${unknown.join(', ')}`);

  const findings = [];
  const errors = [];
  for (const name of selected) {
    try {
      findings.push(...RULES[name](ctx));
    } catch (err) {
      // One failing rule must not stop the whole run; record it and continue.
      errors.push({ rule: name, error: err.message });
    }
  }

  const total = Math.max(ctx.cis.length, 1);
  const scores = {};
  for (const name of selected) {
    const affected = new Set(findings.filter((f) => f.rule === name).map((f) => f.sys_id));
    scores[name] = Math.round(100 * (1 - Math.min(affected.size, total) / total));
  }
  const overall = Math.round(
    Object.values(scores).reduce((a, b) => a + b, 0) / Math.max(Object.keys(scores).length, 1)
  );

  findings.sort((a, b) => SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity] || a.rule.localeCompare(b.rule));

  return {
    generatedAt: ctx.now.toISOString(),
    ciCount: ctx.cis.length,
    relationshipCount: ctx.relationships.length,
    overallScore: overall,
    scores,
    findingCount: findings.length,
    findings,
    errors,
  };
}

/** Render a report as Markdown (for email, Knowledge article, or a PR comment). */
function toMarkdown(report) {
  const lines = [];
  lines.push('# CMDB Health Report');
  lines.push('');
  lines.push(`Generated: ${report.generatedAt}  `);
  lines.push(`CIs evaluated: ${report.ciCount} | Relationships: ${report.relationshipCount}  `);
  lines.push(`**Overall score: ${report.overallScore}/100**`);
  lines.push('');
  lines.push('| Dimension | Score |');
  lines.push('|---|---|');
  for (const [k, v] of Object.entries(report.scores)) lines.push(`| ${k} | ${v} |`);
  lines.push('');
  lines.push(`## Findings (${report.findingCount})`);
  lines.push('');
  lines.push('| Severity | Rule | CI | Class | Detail |');
  lines.push('|---|---|---|---|---|');
  for (const f of report.findings) {
    lines.push(`| ${f.severity} | ${f.rule} | ${f.name || f.sys_id} | ${f.sys_class_name} | ${f.message} |`);
  }
  if (report.errors.length) {
    lines.push('');
    lines.push('## Rule errors');
    for (const e of report.errors) lines.push(`- ${e.rule}: ${e.error}`);
  }
  return lines.join('\n') + '\n';
}

module.exports = { runHealthCheck, toMarkdown };
