'use strict';

/**
 * CMDB health rules.
 *
 * Each rule is a pure function: (context) => Finding[]
 * The context is built from plain CI / relationship objects, so the same rules
 * run in Node (tests, CI pipeline) and inside a ServiceNow Script Include
 * (see servicenow/CMDBHealthChecker.js), where records are read with GlideRecord.
 *
 * Health dimensions follow the ServiceNow CMDB Health model:
 *   completeness, correctness (duplicates / orphans / staleness), and CSDM compliance.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Fields that must be populated per CI class (synthetic policy, adjust per instance). */
const DEFAULT_REQUIRED_FIELDS = {
  cmdb_ci_server: ['name', 'serial_number', 'os', 'support_group', 'owned_by'],
  cmdb_ci_linux_server: ['name', 'serial_number', 'os', 'support_group', 'owned_by'],
  cmdb_ci_win_server: ['name', 'serial_number', 'os', 'support_group', 'owned_by'],
  cmdb_ci_db_instance: ['name', 'support_group', 'owned_by'],
  cmdb_ci_service_auto: ['name', 'support_group', 'owned_by', 'operational_status'],
  cmdb_ci_business_app: ['name', 'owned_by', 'it_application_owner'],
};

/** Classes that are expected to be found by Discovery (and therefore can go stale). */
const DISCOVERABLE_CLASSES = new Set([
  'cmdb_ci_server',
  'cmdb_ci_linux_server',
  'cmdb_ci_win_server',
  'cmdb_ci_db_instance',
]);

function isBlank(value) {
  return value === undefined || value === null || String(value).trim() === '';
}

function finding(rule, severity, ci, message) {
  return {
    rule,
    severity,
    sys_id: ci ? ci.sys_id : null,
    name: ci ? ci.name : null,
    sys_class_name: ci ? ci.sys_class_name : null,
    message,
  };
}

/** Required-field completeness per class. */
function checkCompleteness(ctx) {
  const required = ctx.options.requiredFields || DEFAULT_REQUIRED_FIELDS;
  const out = [];
  for (const ci of ctx.cis) {
    const fields = required[ci.sys_class_name];
    if (!fields) continue;
    const missing = fields.filter((f) => isBlank(ci[f]));
    if (missing.length) {
      out.push(finding('completeness', 'medium', ci, `Missing required field(s): ${missing.join(', ')}`));
    }
  }
  return out;
}

/**
 * Duplicate detection. A simplified version of IRE identification:
 * serial_number first (strong identifier), then name + class (weak identifier).
 */
function checkDuplicates(ctx) {
  const out = [];
  const bySerial = new Map();
  const byNameClass = new Map();
  for (const ci of ctx.cis) {
    if (ci.install_status === '7') continue; // retired CIs are excluded
    if (!isBlank(ci.serial_number)) {
      const key = String(ci.serial_number).trim().toUpperCase();
      if (!bySerial.has(key)) bySerial.set(key, []);
      bySerial.get(key).push(ci);
    }
    const nk = `${ci.sys_class_name}|${String(ci.name || '').trim().toLowerCase()}`;
    if (!byNameClass.has(nk)) byNameClass.set(nk, []);
    byNameClass.get(nk).push(ci);
  }
  const reported = new Set();
  for (const [serial, group] of bySerial) {
    if (group.length < 2) continue;
    for (const ci of group.slice(1)) {
      reported.add(ci.sys_id);
      out.push(finding('duplicate', 'high', ci, `Shares serial number ${serial} with ${group[0].sys_id}`));
    }
  }
  for (const group of byNameClass.values()) {
    if (group.length < 2) continue;
    for (const ci of group.slice(1)) {
      if (reported.has(ci.sys_id)) continue;
      out.push(finding('duplicate', 'medium', ci, `Same name and class as ${group[0].sys_id}`));
    }
  }
  return out;
}

/** CIs with no relationships at all (parent or child). */
function checkOrphans(ctx) {
  const related = new Set();
  for (const r of ctx.relationships) {
    related.add(r.parent);
    related.add(r.child);
  }
  const exempt = new Set(ctx.options.orphanExemptClasses || ['cmdb_ci_business_app']);
  return ctx.cis
    .filter((ci) => ci.install_status !== '7' && !exempt.has(ci.sys_class_name) && !related.has(ci.sys_id))
    .map((ci) => finding('orphan', 'medium', ci, 'CI has no upstream or downstream relationships'));
}

/** Discoverable CIs not seen by Discovery within the staleness window. */
function checkStaleness(ctx) {
  const days = ctx.options.staleAfterDays || 30;
  const now = ctx.now.getTime();
  const out = [];
  for (const ci of ctx.cis) {
    if (!DISCOVERABLE_CLASSES.has(ci.sys_class_name) || ci.install_status === '7') continue;
    if (isBlank(ci.last_discovered)) {
      out.push(finding('stale', 'medium', ci, 'Never discovered'));
      continue;
    }
    const seen = Date.parse(String(ci.last_discovered).replace(' ', 'T') + 'Z');
    if (Number.isNaN(seen)) {
      out.push(finding('stale', 'low', ci, `Unparseable last_discovered value: ${ci.last_discovered}`));
      continue;
    }
    const age = Math.floor((now - seen) / DAY_MS);
    if (age > days) out.push(finding('stale', 'medium', ci, `Last discovered ${age} days ago (threshold ${days})`));
  }
  return out;
}

/**
 * CSDM checks (simplified CSDM 4/5 "crawl/walk" stage):
 *  - every Business Application should be related to at least one Application Service
 *  - every Application Service should depend on at least one infrastructure CI
 */
function checkCsdm(ctx) {
  const out = [];
  const byId = new Map(ctx.cis.map((ci) => [ci.sys_id, ci]));
  const childrenOf = new Map();
  for (const r of ctx.relationships) {
    if (!childrenOf.has(r.parent)) childrenOf.set(r.parent, []);
    childrenOf.get(r.parent).push(byId.get(r.child));
  }
  for (const ci of ctx.cis) {
    const kids = (childrenOf.get(ci.sys_id) || []).filter(Boolean);
    if (ci.sys_class_name === 'cmdb_ci_business_app') {
      if (!kids.some((k) => k.sys_class_name === 'cmdb_ci_service_auto')) {
        out.push(finding('csdm', 'high', ci, 'Business Application is not consumed by any Application Service'));
      }
    }
    if (ci.sys_class_name === 'cmdb_ci_service_auto') {
      if (!kids.some((k) => DISCOVERABLE_CLASSES.has(k.sys_class_name))) {
        out.push(finding('csdm', 'medium', ci, 'Application Service has no infrastructure dependencies mapped'));
      }
    }
  }
  return out;
}

/** Relationships that point at CIs that do not exist (broken references). */
function checkBrokenRelationships(ctx) {
  const ids = new Set(ctx.cis.map((ci) => ci.sys_id));
  return ctx.relationships
    .filter((r) => !ids.has(r.parent) || !ids.has(r.child))
    .map((r) => ({
      rule: 'broken_relationship',
      severity: 'high',
      sys_id: r.sys_id,
      name: null,
      sys_class_name: 'cmdb_rel_ci',
      message: `Relationship references missing CI (parent=${r.parent}, child=${r.child})`,
    }));
}

const RULES = {
  completeness: checkCompleteness,
  duplicate: checkDuplicates,
  orphan: checkOrphans,
  stale: checkStaleness,
  csdm: checkCsdm,
  broken_relationship: checkBrokenRelationships,
};

module.exports = {
  RULES,
  DEFAULT_REQUIRED_FIELDS,
  DISCOVERABLE_CLASSES,
  checkCompleteness,
  checkDuplicates,
  checkOrphans,
  checkStaleness,
  checkCsdm,
  checkBrokenRelationships,
};
