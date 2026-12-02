'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

const { runHealthCheck, toMarkdown } = require('../src/healthChecker');
const rules = require('../src/rules');

const NOW = new Date('2026-12-01T00:00:00Z');
const ci = (o) => ({ install_status: '1', ...o });

test('completeness flags missing required fields per class', () => {
  const out = rules.checkCompleteness({
    cis: [ci({ sys_id: 'a', name: 'srv1', sys_class_name: 'cmdb_ci_linux_server', serial_number: 'X', os: 'Linux', support_group: '', owned_by: 'u' })],
    options: {},
  });
  assert.equal(out.length, 1);
  assert.match(out[0].message, /support_group/);
});

test('duplicates: serial match is high, name+class match is medium, retired ignored', () => {
  const cis = [
    ci({ sys_id: '1', name: 'a', sys_class_name: 'cmdb_ci_linux_server', serial_number: 'sn1' }),
    ci({ sys_id: '2', name: 'b', sys_class_name: 'cmdb_ci_linux_server', serial_number: 'SN1 ' }),
    ci({ sys_id: '3', name: 'c', sys_class_name: 'cmdb_ci_win_server' }),
    ci({ sys_id: '4', name: 'C', sys_class_name: 'cmdb_ci_win_server' }),
    ci({ sys_id: '5', name: 'x', sys_class_name: 'cmdb_ci_linux_server', serial_number: 'sn1', install_status: '7' }),
  ];
  const out = rules.checkDuplicates({ cis, options: {} });
  assert.deepEqual(out.map((f) => [f.sys_id, f.severity]), [['2', 'high'], ['4', 'medium']]);
});

test('orphans exclude business applications and retired CIs', () => {
  const cis = [
    ci({ sys_id: '1', sys_class_name: 'cmdb_ci_linux_server' }),
    ci({ sys_id: '2', sys_class_name: 'cmdb_ci_business_app' }),
    ci({ sys_id: '3', sys_class_name: 'cmdb_ci_linux_server', install_status: '7' }),
  ];
  const out = rules.checkOrphans({ cis, relationships: [], options: {} });
  assert.deepEqual(out.map((f) => f.sys_id), ['1']);
});

test('staleness uses threshold and handles never-discovered / bad dates', () => {
  const cis = [
    ci({ sys_id: 'fresh', sys_class_name: 'cmdb_ci_linux_server', last_discovered: '2026-11-25 00:00:00' }),
    ci({ sys_id: 'old', sys_class_name: 'cmdb_ci_linux_server', last_discovered: '2026-09-01 00:00:00' }),
    ci({ sys_id: 'never', sys_class_name: 'cmdb_ci_win_server', last_discovered: '' }),
    ci({ sys_id: 'bad', sys_class_name: 'cmdb_ci_win_server', last_discovered: 'not-a-date' }),
    ci({ sys_id: 'app', sys_class_name: 'cmdb_ci_business_app', last_discovered: '' }),
  ];
  const out = rules.checkStaleness({ cis, now: NOW, options: { staleAfterDays: 30 } });
  assert.deepEqual(out.map((f) => f.sys_id).sort(), ['bad', 'never', 'old']);
});

test('CSDM: business app needs an application service; service needs infrastructure', () => {
  const cis = [
    ci({ sys_id: 'ba1', sys_class_name: 'cmdb_ci_business_app' }),
    ci({ sys_id: 'ba2', sys_class_name: 'cmdb_ci_business_app' }),
    ci({ sys_id: 'as1', sys_class_name: 'cmdb_ci_service_auto' }),
    ci({ sys_id: 'srv', sys_class_name: 'cmdb_ci_linux_server' }),
  ];
  const relationships = [{ parent: 'ba1', child: 'as1' }];
  const out = rules.checkCsdm({ cis, relationships, options: {} });
  assert.deepEqual(out.map((f) => f.sys_id).sort(), ['as1', 'ba2']);
  const fixed = rules.checkCsdm({ cis, relationships: [...relationships, { parent: 'as1', child: 'srv' }], options: {} });
  assert.deepEqual(fixed.map((f) => f.sys_id), ['ba2']);
});

test('broken relationships are detected', () => {
  const out = rules.checkBrokenRelationships({ cis: [ci({ sys_id: 'a' })], relationships: [{ sys_id: 'r', parent: 'a', child: 'zzz' }] });
  assert.equal(out.length, 1);
});

test('runHealthCheck validates input and rule names', () => {
  assert.throws(() => runHealthCheck({}), TypeError);
  assert.throws(() => runHealthCheck({ cis: [], relationships: [] }, { rules: ['nope'] }), /Unknown rule/);
});

test('a failing rule is reported, not fatal', () => {
  const r = runHealthCheck({ cis: [null], relationships: [] }, { now: NOW, rules: ['completeness'] });
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].rule, 'completeness');
  assert.equal(typeof r.overallScore, 'number');
});

test('sample dataset produces a stable, plausible report', () => {
  const data = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', f), 'utf8'));
  const report = runHealthCheck({ cis: data('sample_cis.json'), relationships: data('sample_relationships.json') }, { now: NOW });
  assert.equal(report.ciCount, 30);
  assert.ok(report.overallScore > 0 && report.overallScore < 100);
  for (const rule of ['completeness', 'duplicate', 'orphan', 'stale', 'csdm', 'broken_relationship']) {
    assert.ok(report.findings.some((f) => f.rule === rule), `expected at least one ${rule} finding`);
  }
  assert.equal(report.findings[0].severity, 'high');
  assert.match(toMarkdown(report), /# CMDB Health Report/);
});

test('CLI exits non-zero on bad input and writes a report on good input', () => {
  const cli = path.join(__dirname, '..', 'src', 'cli.js');
  assert.throws(() => execFileSync('node', [cli, '--cis', 'missing.json', '--rels', 'missing.json'], { stdio: 'pipe' }));
  const out = execFileSync('node', [cli, '--cis', 'data/sample_cis.json', '--rels', 'data/sample_relationships.json', '--format', 'json'], {
    cwd: path.join(__dirname, '..'),
  });
  assert.equal(JSON.parse(out).ciCount, 30);
});
