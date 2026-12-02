# CMDB Health Report

Generated: 2026-12-02T21:14:48.794Z  
CIs evaluated: 30 | Relationships: 22  
**Overall score: 93/100**

| Dimension | Score |
|---|---|
| completeness | 90 |
| duplicate | 97 |
| orphan | 93 |
| stale | 87 |
| csdm | 93 |
| broken_relationship | 97 |

## Findings (13)

| Severity | Rule | CI | Class | Detail |
|---|---|---|---|---|
| high | broken_relationship | r0000000000000000000000000000016 | cmdb_rel_ci | Relationship references missing CI (parent=00000000000000000000000000000006, child=ffffffffffffffffffffffffffffffff) |
| high | csdm | Legacy Reporting | cmdb_ci_business_app | Business Application is not consumed by any Application Service |
| high | duplicate | lnx-app-dup | cmdb_ci_linux_server | Shares serial number SN-DEMO-1002 with 0000000000000000000000000000000b |
| medium | completeness | lnx-app-003 | cmdb_ci_linux_server | Missing required field(s): support_group |
| medium | completeness | lnx-app-005 | cmdb_ci_linux_server | Missing required field(s): serial_number |
| medium | completeness | Legacy Reporting | cmdb_ci_business_app | Missing required field(s): it_application_owner |
| medium | csdm | Field Dispatch - PROD | cmdb_ci_service_auto | Application Service has no infrastructure dependencies mapped |
| medium | orphan | db-inst-03 | cmdb_ci_db_instance | CI has no upstream or downstream relationships |
| medium | orphan | win-legacy-099 | cmdb_ci_win_server | CI has no upstream or downstream relationships |
| medium | stale | lnx-app-006 | cmdb_ci_linux_server | Last discovered 47 days ago (threshold 30) |
| medium | stale | win-app-007 | cmdb_ci_win_server | Last discovered 92 days ago (threshold 30) |
| medium | stale | win-app-013 | cmdb_ci_win_server | Last discovered 64 days ago (threshold 30) |
| medium | stale | win-legacy-099 | cmdb_ci_win_server | Never discovered |
