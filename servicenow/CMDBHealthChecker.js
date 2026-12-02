/**
 * Script Include: CMDBHealthChecker  (scoped app: x_demo_cmdb_health)
 * Accessible from: This application scope only
 *
 * Thin ServiceNow adapter around the platform-independent rules in src/rules.js.
 * The rule functions are pasted into a second Script Include (CMDBHealthRules)
 * during build; this file only handles data access, batching, and output.
 *
 * Usage (Background Script / Scheduled Script Execution):
 *   var report = new x_demo_cmdb_health.CMDBHealthChecker({ staleAfterDays: 30 }).run();
 *   gs.info('CMDB health score: ' + report.overallScore);
 *
 * Design notes
 *  - Reads only the fields each rule needs (GlideRecord with explicit field list via getValue).
 *  - Uses setLimit + chooseWindow paging so large CMDBs do not exceed transaction quotas.
 *  - Never writes to CMDB tables; findings go to a custom table for review/remediation.
 *  - Runs as a scheduled job under a dedicated read-only integration user (least privilege).
 */
var CMDBHealthChecker = Class.create();
CMDBHealthChecker.prototype = {
  PAGE_SIZE: 5000,
  CI_FIELDS: ['sys_id', 'name', 'sys_class_name', 'serial_number', 'os', 'support_group',
    'owned_by', 'it_application_owner', 'operational_status', 'install_status', 'last_discovered'],

  initialize: function (options) {
    this.options = options || {};
    this.log = new GSLog('x_demo_cmdb_health.log.level', 'CMDBHealthChecker');
  },

  run: function () {
    var input = { cis: this._readCis(), relationships: this._readRelationships() };
    var report = new x_demo_cmdb_health.CMDBHealthRules().runHealthCheck(input, this.options);
    this._persistFindings(report);
    this.log.info('CMDB health run complete. Score=' + report.overallScore +
      ', findings=' + report.findingCount + ', ruleErrors=' + report.errors.length);
    return report;
  },

  _readCis: function () {
    var out = [];
    var start = 0;
    var fetched;
    do {
      fetched = 0;
      var gr = new GlideRecord('cmdb_ci');
      gr.addEncodedQuery(this.options.ciFilter || 'install_status!=7');
      gr.orderBy('sys_id');
      gr.chooseWindow(start, start + this.PAGE_SIZE);
      gr.query();
      while (gr.next()) {
        var ci = {};
        for (var i = 0; i < this.CI_FIELDS.length; i++) {
          ci[this.CI_FIELDS[i]] = gr.getValue(this.CI_FIELDS[i]) || '';
        }
        out.push(ci);
        fetched++;
      }
      start += this.PAGE_SIZE;
    } while (fetched === this.PAGE_SIZE);
    return out;
  },

  _readRelationships: function () {
    var out = [];
    var gr = new GlideRecord('cmdb_rel_ci');
    gr.query();
    while (gr.next()) {
      out.push({
        sys_id: gr.getUniqueValue(),
        parent: gr.getValue('parent'),
        child: gr.getValue('child'),
        type: gr.getDisplayValue('type'),
      });
    }
    return out;
  },

  _persistFindings: function (report) {
    // Custom table x_demo_cmdb_health_finding (fields: run_id, rule, severity, ci, message)
    var runId = gs.generateGUID();
    for (var i = 0; i < report.findings.length; i++) {
      var f = report.findings[i];
      var rec = new GlideRecord('x_demo_cmdb_health_finding');
      rec.initialize();
      rec.setValue('run_id', runId);
      rec.setValue('rule', f.rule);
      rec.setValue('severity', f.severity);
      rec.setValue('ci', f.sys_id);
      rec.setValue('message', f.message);
      rec.insert();
    }
  },

  type: 'CMDBHealthChecker',
};
