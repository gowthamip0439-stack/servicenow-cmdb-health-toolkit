# ServiceNow CMDB Health Toolkit

![CI](https://github.com/gowthamip0439-stack/servicenow-cmdb-health-toolkit/actions/workflows/ci.yml/badge.svg)

Data-quality checks for a ServiceNow CMDB, aligned with the CMDB Health model and the Common Service Data Model (CSDM). The rules are plain JavaScript, so they run in a CI pipeline against exported data **and** inside a ServiceNow Script Include against live tables.

> Representative portfolio project. It uses synthetic data only and contains no employer or client code, data, or configuration. Built with AI-assisted development.

## Business problem

Change, Incident, and Event Management all depend on the CMDB. When CIs are duplicated, stale, missing owners, or not linked to the services they support, impact analysis is wrong, alerts route to the wrong team, and audits find gaps. Platform teams need a repeatable way to measure CMDB health and give owners a concrete remediation list.

## What it checks

| Rule | What it finds | Why it matters |
|---|---|---|
| `completeness` | Required fields missing per CI class (support group, owner, serial number, OS) | Incidents and changes cannot be routed or approved correctly |
| `duplicate` | Same serial number (strong) or same name and class (weak), retired CIs excluded | Duplicates split history and break impact analysis; mirrors IRE identification rules |
| `orphan` | CIs with no relationships | Unmapped CIs never show up in service impact |
| `stale` | Discoverable CIs not seen by Discovery within N days | Points to decommissioned assets or failing Discovery schedules / MID Server credentials |
| `csdm` | Business Applications with no Application Service; Application Services with no infrastructure | Core CSDM "walk" stage requirement for service-aware operations |
| `broken_relationship` | `cmdb_rel_ci` rows that reference missing CIs | Causes errors in dependency views and Service Mapping |

Each dimension gets a 0-100 score (share of CIs without a finding) and an overall score.

## Architecture

```mermaid
flowchart LR
  subgraph ServiceNow instance
    A[cmdb_ci / cmdb_rel_ci] -->|GlideRecord, paged reads| B[CMDBHealthChecker Script Include]
    B --> C[CMDBHealthRules - same rules as src/rules.js]
    C --> D[x_demo_cmdb_health_finding table]
    D --> E[Dashboard / remediation tasks]
  end
  subgraph CI pipeline / local
    F[JSON export - synthetic sample] --> G[src/cli.js]
    G --> H[src/rules.js]
    H --> I[Markdown / JSON report]
  end
```

## Tech stack

JavaScript (ES2020, Node 20+), Node built-in test runner, GitHub Actions. ServiceNow side: Script Include, GlideRecord, scheduled job, scoped application table.

## Quick start

```bash
git clone https://github.com/gowthamip0439-stack/servicenow-cmdb-health-toolkit.git
cd servicenow-cmdb-health-toolkit
npm test          # 10 unit tests, no dependencies to install
node src/cli.js --cis data/sample_cis.json --rels data/sample_relationships.json
node src/cli.js --cis data/sample_cis.json --rels data/sample_relationships.json --format json --out report.json
```

Options: `--stale-days N` (default 30), `--format md|json`, `--out <file>`.

## Sample output

From the synthetic dataset (30 CIs, 22 relationships). Full report: [docs/sample-report.md](docs/sample-report.md)

```
Overall score: 93/100
| high   | duplicate | lnx-app-dup    | Shares serial number SN-DEMO-1002 with ...
| high   | csdm      | Legacy Reporting | Business Application is not consumed by any Application Service
| medium | stale     | win-app-007    | Last discovered 92 days ago (threshold 30)
```

## Using it in ServiceNow

1. Create a scoped app (`x_demo_cmdb_health`) and a table `x_demo_cmdb_health_finding` (run_id, rule, severity, ci, message).
2. Create Script Include `CMDBHealthRules` with the contents of `src/rules.js` and `src/healthChecker.js` (remove the `require`/`module.exports` lines).
3. Create Script Include `CMDBHealthChecker` from [servicenow/CMDBHealthChecker.js](servicenow/CMDBHealthChecker.js).
4. Schedule a Scheduled Script Execution that runs `new x_demo_cmdb_health.CMDBHealthChecker({ staleAfterDays: 30 }).run();` as a read-only service account.
5. Report on the findings table or create remediation tasks for each support group.

## Error handling and logging

- Invalid input or unknown rule names fail fast with a clear message.
- A rule that throws is recorded in `report.errors` and the remaining rules still run.
- The CLI exits with code 2 on errors so pipelines fail visibly.
- The ServiceNow adapter logs through `GSLog` with a configurable log level property.

## Security considerations

- Read-only against CMDB tables; findings go to a separate table.
- Intended to run as a dedicated least-privilege service account.
- No credentials, instance URLs, or real hostnames in this repository. Sample data is generated.

## Limitations and next steps

- Duplicate detection is a simplified version of IRE identification rules (no reconciliation or data-source precedence).
- CSDM checks cover the core "walk" stage only, not Technical Services or Service Offerings.
- Next: Technical Service Offering checks, trend history per run, and an export to Performance Analytics indicators.

## License

MIT
