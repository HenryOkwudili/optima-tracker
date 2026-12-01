# Gap Analysis

Generated 1 December 2026. Reconciled against `backup/pre-copilot` before feature implementation. `Divergent` means the original behavior conflicts with a BRD rule.

## Functional requirements — one row per requirements.csv line

| ID | BRD status | ACTUAL status | Original code | Evidence | Gap | Phase | Effort |
|---|---|---|---|---|---|---|---|
| FR-AUT-01 | Built | Partial | Original: Missing | Setup/login and scrypt password storage exist; breach/reuse/invitations still pending | FR-AUT-01/02 | Phase 1 | M |
| FR-AUT-02 | Built | Partial | Original: Missing | Setup/login and scrypt password storage exist; breach/reuse/invitations still pending | FR-AUT-01/02 | Phase 1 | M |
| FR-AUT-03 | Built | Done | Original: Missing | Server has random hashed 30-day session cookies and logout revocation | FR-AUT-03 | Phase 1 | M |
| FR-AUT-04 | Built | Partial | Original: Missing | Reset request/submit, 1-hour rows and session revocation exist | FR-AUT-04 | Phase 1 | M |
| FR-AUT-05 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-AUT-05 | Unassigned | L |
| FR-AUT-06 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-AUT-06 | Unassigned | L |
| FR-AUT-07 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-AUT-07 | Unassigned | L |
| FR-AUT-08 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-AUT-08 | Unassigned | L |
| FR-AUT-09 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-AUT-09 | Unassigned | L |
| FR-AUT-10 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-AUT-10 | Unassigned | L |
| FR-AUT-11 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-AUT-11 | Unassigned | L |
| FR-AUT-12 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-AUT-12 | Unassigned | L |
| FR-AUT-13 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-AUT-13 | Unassigned | L |
| FR-AUT-14 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-AUT-14 | Unassigned | L |
| FR-AUT-15 | Partial | Partial | Original: Missing | Minimum 12 and refusal UI/server logic are partial; breach/reuse remain off/defaulted | FR-AUT-15 | Phase 1 | M |
| FR-WSP-01 | Built | Partial | Original: Missing | Workspace tables, roles, create/delete/restore, settings and timezone foundation exist; UI and full isolation remain | FR-WSP-01 | Phase 1 | M/L |
| FR-WSP-02 | Built | Partial | Original: Missing | Workspace tables, roles, create/delete/restore, settings and timezone foundation exist; UI and full isolation remain | FR-WSP-02 | Phase 1 | M/L |
| FR-WSP-03 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-WSP-03 | Unassigned | L |
| FR-WSP-04 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-WSP-04 | Unassigned | L |
| FR-WSP-05 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-WSP-05 | Unassigned | L |
| FR-WSP-06 | Built | Partial | Original: Missing | Workspace tables, roles, create/delete/restore, settings and timezone foundation exist; UI and full isolation remain | FR-WSP-06 | Phase 1 | M/L |
| FR-WSP-07 | Partial | Partial | Original: Missing | Workspace tables, roles, create/delete/restore, settings and timezone foundation exist; UI and full isolation remain | FR-WSP-07 | Phase 1 | M/L |
| FR-WSP-08 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-WSP-08 | Unassigned | L |
| FR-WSP-09 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-WSP-09 | Unassigned | L |
| FR-WSP-10 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-WSP-10 | Unassigned | L |
| FR-WSP-11 | Planned | Partial | Original: Missing | Workspace tables, roles, create/delete/restore, settings and timezone foundation exist; UI and full isolation remain | FR-WSP-11 | Phase 1 | M/L |
| FR-WSP-12 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-WSP-12 | Unassigned | L |
| FR-PRJ-01 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-PRJ-01 | Unassigned | L |
| FR-PRJ-02 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-PRJ-02 | Unassigned | L |
| FR-PRJ-03 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-PRJ-03 | Unassigned | L |
| FR-PRJ-04 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-PRJ-04 | Unassigned | L |
| FR-PRJ-05 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-PRJ-05 | Unassigned | L |
| FR-PRJ-06 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-PRJ-06 | Unassigned | L |
| FR-PRJ-07 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-PRJ-07 | Unassigned | L |
| FR-PRJ-08 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-PRJ-08 | Unassigned | L |
| FR-PRJ-09 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-PRJ-09 | Unassigned | L |
| FR-TSK-01 | Built | Partial | Original: Present but unstructured | Original task CRUD/subtasks/validation exist; BRD auth, history, conflict and project boundaries need verification | FR-TSK-01 | Phase 2 | M |
| FR-TSK-02 | Built | Partial | Original: Present but unstructured | Original task CRUD/subtasks/validation exist; BRD auth, history, conflict and project boundaries need verification | FR-TSK-02 | Phase 2 | M |
| FR-TSK-03 | Built | Partial | Original: Present but unstructured | Original task CRUD/subtasks/validation exist; BRD auth, history, conflict and project boundaries need verification | FR-TSK-03 | Phase 2 | M |
| FR-TSK-04 | Built | Partial | Original: Present but unstructured | Original task CRUD/subtasks/validation exist; BRD auth, history, conflict and project boundaries need verification | FR-TSK-04 | Phase 2 | M |
| FR-TSK-05 | Built | Partial | Original: Present but unstructured | Original task CRUD/subtasks/validation exist; BRD auth, history, conflict and project boundaries need verification | FR-TSK-05 | Phase 2 | M |
| FR-TSK-06 | Built | Partial | Original: Present but unstructured | Original task CRUD/subtasks/validation exist; BRD auth, history, conflict and project boundaries need verification | FR-TSK-06 | Phase 2 | M |
| FR-TSK-07 | Built | Partial | Original: Present but unstructured | Original task CRUD/subtasks/validation exist; BRD auth, history, conflict and project boundaries need verification | FR-TSK-07 | Phase 2 | M |
| FR-TSK-08 | Built | Partial | Original: Present but unstructured | Original task CRUD/subtasks/validation exist; BRD auth, history, conflict and project boundaries need verification | FR-TSK-08 | Phase 2 | M |
| FR-TSK-09 | Built | Partial | Original: Present but unstructured | Original task CRUD/subtasks/validation exist; BRD auth, history, conflict and project boundaries need verification | FR-TSK-09 | Phase 2 | M |
| FR-TSK-10 | Planned | Partial | Original: Missing; task_assignees, member validation and assignee sync exist | Add notifications, My Tasks and full assignee UI/API behavior | FR-TSK-10 | Phase 2 | M |
| FR-TSK-11 | Planned | Missing | Original: Not directly confirmed | Verify implementation against acceptance criterion | FR-TSK-11 | Unassigned | M |
| FR-TSK-12 | Planned | Partial | Original: Missing; parentTaskId and five-level/cycle validation exist | Add aggregate progress, estimates/story-points roll-up and UI | FR-TSK-12 | Phase 2 | M |
| FR-TSK-13 | Planned | Missing | Original: Not directly confirmed | Verify implementation against acceptance criterion | FR-TSK-13 | Unassigned | M |
| FR-TSK-14 | Planned | Missing | Original: Not directly confirmed | Verify implementation against acceptance criterion | FR-TSK-14 | Unassigned | M |
| FR-TSK-15 | Planned | Partial | Original: Missing | Original permanent delete became 30-day soft delete with restore for tasks/subtasks | FR-TSK-15 | Phase 1 | M |
| FR-TSK-16 | Planned | Missing | Original: Not directly confirmed | Verify implementation against acceptance criterion | FR-TSK-16 | Unassigned | M |
| FR-REL-01 | Built | Partial | Original: Partially present | Subtasks and one-level recurrence/daily close-out behavior exist; loop relations and full recurrence need work | FR-REL-01 | Phase 2 | M |
| FR-REL-02 | Built | Partial | Original: Partially present | Subtasks and one-level recurrence/daily close-out behavior exist; loop relations and full recurrence need work | FR-REL-02 | Phase 2 | M |
| FR-REL-03 | Built | Partial | Original: Partially present | Subtasks and one-level recurrence/daily close-out behavior exist; loop relations and full recurrence need work | FR-REL-03 | Phase 2 | M |
| FR-REL-04 | Built | Partial | Original: Partially present | Subtasks and one-level recurrence/daily close-out behavior exist; loop relations and full recurrence need work | FR-REL-04 | Phase 2 | M |
| FR-REL-05 | Built | Partial | Original: Partially present | Subtasks and one-level recurrence/daily close-out behavior exist; loop relations and full recurrence need work | FR-REL-05 | Phase 2 | M |
| FR-REL-06 | Planned | Missing | Original: Not directly confirmed | Verify implementation against acceptance criterion | FR-REL-06 | Unassigned | M |
| FR-REL-07 | Planned | Missing | Original: Not directly confirmed | Verify implementation against acceptance criterion | FR-REL-07 | Unassigned | M |
| FR-REL-08 | Planned | Missing | Original: Not directly confirmed | Verify implementation against acceptance criterion | FR-REL-08 | Unassigned | M |
| FR-FLD-01 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-FLD-01 | Unassigned | L |
| FR-FLD-02 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-FLD-02 | Unassigned | L |
| FR-FLD-03 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-FLD-03 | Unassigned | L |
| FR-FLD-04 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-FLD-04 | Unassigned | L |
| FR-FLD-05 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-FLD-05 | Unassigned | L |
| FR-FLD-06 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-FLD-06 | Unassigned | L |
| FR-FLD-07 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-FLD-07 | Unassigned | L |
| FR-VWS-01 | Built | Partial | Original: Present | Original list/board/calendar-like/daily UI exists; BRD filtering, keyboard and view parity need verification | FR-VWS-01 | Phase 3 | M |
| FR-VWS-02 | Built | Partial | Original: Present | Original list/board/calendar-like/daily UI exists; BRD filtering, keyboard and view parity need verification | FR-VWS-02 | Phase 3 | M |
| FR-VWS-03 | Built | Missing | Original: Not directly confirmed | Verify implementation against acceptance criterion | FR-VWS-03 | Unassigned | M |
| FR-VWS-04 | Built | Missing | Original: Not directly confirmed | Verify implementation against acceptance criterion | FR-VWS-04 | Unassigned | M |
| FR-VWS-05 | Built | Partial | Original: Present | Original list/board/calendar-like/daily UI exists; BRD filtering, keyboard and view parity need verification | FR-VWS-05 | Phase 3 | M |
| FR-VWS-06 | Built | Partial | Original: Present | Original list/board/calendar-like/daily UI exists; BRD filtering, keyboard and view parity need verification | FR-VWS-06 | Phase 3 | M |
| FR-VWS-07 | Built | Partial | Original: Present | Original list/board/calendar-like/daily UI exists; BRD filtering, keyboard and view parity need verification | FR-VWS-07 | Phase 3 | M |
| FR-VWS-08 | Planned | Missing | Original: Not directly confirmed | Verify implementation against acceptance criterion | FR-VWS-08 | Unassigned | M |
| FR-VWS-09 | Planned | Missing | Original: Not directly confirmed | Verify implementation against acceptance criterion | FR-VWS-09 | Unassigned | M |
| FR-VWS-10 | Planned | Missing | Original: Not directly confirmed | Verify implementation against acceptance criterion | FR-VWS-10 | Unassigned | M |
| FR-VWS-11 | Planned | Missing | Original: Not directly confirmed | Verify implementation against acceptance criterion | FR-VWS-11 | Unassigned | M |
| FR-VWS-12 | Planned | Missing | Original: Not directly confirmed | Verify implementation against acceptance criterion | FR-VWS-12 | Unassigned | M |
| FR-VWS-13 | Planned | Missing | Original: Not directly confirmed | Verify implementation against acceptance criterion | FR-VWS-13 | Unassigned | M |
| FR-SPR-01 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-SPR-01 | Unassigned | L |
| FR-SPR-02 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-SPR-02 | Unassigned | L |
| FR-SPR-03 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-SPR-03 | Unassigned | L |
| FR-SPR-04 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-SPR-04 | Unassigned | L |
| FR-SPR-05 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-SPR-05 | Unassigned | L |
| FR-SPR-06 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-SPR-06 | Unassigned | L |
| FR-SPR-07 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-SPR-07 | Unassigned | L |
| FR-SPR-08 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-SPR-08 | Unassigned | L |
| FR-SPR-09 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-SPR-09 | Unassigned | L |
| FR-SPR-10 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-SPR-10 | Unassigned | L |
| FR-SRC-01 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-SRC-01 | Unassigned | L |
| FR-SRC-02 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-SRC-02 | Unassigned | L |
| FR-SRC-03 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-SRC-03 | Unassigned | L |
| FR-SRC-04 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-SRC-04 | Unassigned | L |
| FR-SRC-05 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-SRC-05 | Unassigned | L |
| FR-SRC-06 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-SRC-06 | Unassigned | L |
| FR-SRC-07 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-SRC-07 | Unassigned | L |
| FR-SRC-08 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-SRC-08 | Unassigned | L |
| FR-SRC-09 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-SRC-09 | Unassigned | L |
| FR-COL-01 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-COL-01 | Unassigned | L |
| FR-COL-02 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-COL-02 | Unassigned | L |
| FR-COL-03 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-COL-03 | Unassigned | L |
| FR-COL-04 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-COL-04 | Unassigned | L |
| FR-COL-05 | Partial | Missing | Original: Missing | No implementation matching this requirement is present | FR-COL-05 | Unassigned | L |
| FR-COL-06 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-COL-06 | Unassigned | L |
| FR-COL-07 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-COL-07 | Unassigned | L |
| FR-NTF-01 | Built | Partial | Original: Notifications UI present | BRD notification model/preferences foundation exists; server delivery/digest remains | FR-NTF-01 | Phase 3 | M |
| FR-NTF-02 | Built | Partial | Original: Notifications UI present | BRD notification model/preferences foundation exists; server delivery/digest remains | FR-NTF-02 | Phase 3 | M |
| FR-NTF-03 | Built | Partial | Original: Notifications UI present | BRD notification model/preferences foundation exists; server delivery/digest remains | FR-NTF-03 | Phase 3 | M |
| FR-NTF-04 | Built | Partial | Original: Notifications UI present | BRD notification model/preferences foundation exists; server delivery/digest remains | FR-NTF-04 | Phase 3 | M |
| FR-NTF-05 | Built | Partial | Original: Notifications UI present | BRD notification model/preferences foundation exists; server delivery/digest remains | FR-NTF-05 | Phase 3 | M |
| FR-NTF-06 | Planned | Partial | Original: Notifications UI present | BRD notification model/preferences foundation exists; server delivery/digest remains | FR-NTF-06 | Phase 3 | M |
| FR-NTF-07 | Planned | Partial | Original: Notifications UI present | BRD notification model/preferences foundation exists; server delivery/digest remains | FR-NTF-07 | Phase 3 | M |
| FR-NTF-08 | Planned | Partial | Original: Notifications UI present | BRD notification model/preferences foundation exists; server delivery/digest remains | FR-NTF-08 | Phase 3 | M |
| FR-FIL-01 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-FIL-01 | Unassigned | L |
| FR-FIL-02 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-FIL-02 | Unassigned | L |
| FR-FIL-03 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-FIL-03 | Unassigned | L |
| FR-FIL-04 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-FIL-04 | Unassigned | L |
| FR-FIL-05 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-FIL-05 | Unassigned | L |
| FR-FIL-06 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-FIL-06 | Unassigned | L |
| FR-FIL-07 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-FIL-07 | Unassigned | L |
| FR-RPT-01 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-RPT-01 | Unassigned | L |
| FR-RPT-02 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-RPT-02 | Unassigned | L |
| FR-RPT-03 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-RPT-03 | Unassigned | L |
| FR-RPT-04 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-RPT-04 | Unassigned | L |
| FR-RPT-05 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-RPT-05 | Unassigned | L |
| FR-RPT-06 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-RPT-06 | Unassigned | L |
| FR-IMP-01 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-IMP-01 | Unassigned | L |
| FR-IMP-02 | Built | Missing | Original: Missing | No implementation matching this requirement is present | FR-IMP-02 | Unassigned | L |
| FR-IMP-03 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-IMP-03 | Unassigned | L |
| FR-IMP-04 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-IMP-04 | Unassigned | L |
| FR-IMP-05 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-IMP-05 | Unassigned | L |
| FR-IMP-06 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-IMP-06 | Unassigned | L |
| FR-AUTO-01 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-AUTO-01 | Unassigned | L |
| FR-AUTO-02 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-AUTO-02 | Unassigned | L |
| FR-AUTO-03 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-AUTO-03 | Unassigned | L |
| FR-AUTO-04 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-AUTO-04 | Unassigned | L |
| FR-AUTO-05 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-AUTO-05 | Unassigned | L |
| FR-AUTO-06 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-AUTO-06 | Unassigned | L |
| FR-TIM-01 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-TIM-01 | Unassigned | L |
| FR-TIM-02 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-TIM-02 | Unassigned | L |
| FR-TIM-03 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-TIM-03 | Unassigned | L |
| FR-TIM-04 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-TIM-04 | Unassigned | L |
| FR-DOC-01 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-DOC-01 | Unassigned | L |
| FR-DOC-02 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-DOC-02 | Unassigned | L |
| FR-DOC-03 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-DOC-03 | Unassigned | L |
| FR-DOC-04 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-DOC-04 | Unassigned | L |
| FR-INT-01 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-INT-01 | Unassigned | L |
| FR-INT-02 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-INT-02 | Unassigned | L |
| FR-INT-03 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-INT-03 | Unassigned | L |
| FR-INT-04 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-INT-04 | Unassigned | L |
| FR-INT-05 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-INT-05 | Unassigned | L |
| FR-INT-06 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-INT-06 | Unassigned | L |
| FR-ADM-01 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-ADM-01 | Unassigned | L |
| FR-ADM-02 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-ADM-02 | Unassigned | L |
| FR-ADM-03 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-ADM-03 | Unassigned | L |
| FR-ADM-04 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-ADM-04 | Unassigned | L |
| FR-ADM-05 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-ADM-05 | Unassigned | L |
| FR-ADM-06 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-ADM-06 | Unassigned | L |
| FR-AI-01 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-AI-01 | Unassigned | L |
| FR-AI-02 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-AI-02 | Unassigned | L |
| FR-AI-03 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-AI-03 | Unassigned | L |
| FR-AI-04 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-AI-04 | Unassigned | L |
| FR-AI-05 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-AI-05 | Unassigned | L |
| FR-MOB-01 | Partial | Missing | Original: Missing | No implementation matching this requirement is present | FR-MOB-01 | Unassigned | L |
| FR-MOB-02 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-MOB-02 | Unassigned | L |
| FR-MOB-03 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-MOB-03 | Unassigned | L |
| FR-MOB-04 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-MOB-04 | Unassigned | L |
| FR-MOB-05 | Planned | Missing | Original: Missing | No implementation matching this requirement is present | FR-MOB-05 | Unassigned | L |
| FR-BRN-01 | Built | Done | Original: Present | Cortex Tracker name was already introduced in this baseline; keep consistent | FR-BRN-01 | Phase 6 | S |
| FR-BRN-02 | Planned | Missing | Original: Missing | Manual trademark clearance remains external | FR-BRN-02 | Phase 6 | S |

## Business rules — BRL-01 to BRL-26

| ID | BRD status | ACTUAL status | Original code | Evidence | Gap | Phase | Effort |
|---|---|---|---|---|---|---|---|
| BRL-01 | Required | Missing | Original: Missing | No centralized server policy found | Implement and test server-side | Phase 1+ | M |
| BRL-02 | Required | Missing | Original: Missing | No centralized server policy found | Implement and test server-side | Phase 1+ | M |
| BRL-03 | Required | Missing | Original: Missing | No centralized server policy found | Implement and test server-side | Phase 1+ | M |
| BRL-04 | Required | Missing | Original: Missing | No centralized server policy found | Implement and test server-side | Phase 1+ | M |
| BRL-05 | Required | Missing | Original: Missing | No centralized server policy found | Implement and test server-side | Phase 1+ | M |
| BRL-06 | Required | Missing | Original: Missing | No centralized server policy found | Implement and test server-side | Phase 1+ | M |
| BRL-07 | Required | Partial | Original: Partial or missing | Plain due date/time fields exist; workspace timezone foundation exists | Implement and test server-side | Phase 1+ | M |
| BRL-08 | Required | Missing | Original: Missing | No centralized server policy found | Implement and test server-side | Phase 1+ | M |
| BRL-09 | Required | Missing | Original: Missing | No centralized server policy found | Implement and test server-side | Phase 1+ | M |
| BRL-10 | Required | Missing | Original: Missing | No centralized server policy found | Implement and test server-side | Phase 1+ | M |
| BRL-11 | Required | Missing | Original: Missing | No centralized server policy found | Implement and test server-side | Phase 1+ | M |
| BRL-12 | Required | Missing | Original: Missing | No centralized server policy found | Implement and test server-side | Phase 1+ | M |
| BRL-13 | Required | Partial | Original: Partial or missing | Workspace last-owner checks exist | Implement and test server-side | Phase 1+ | M |
| BRL-14 | Required | Partial | Original: Partial or missing | Task delete/trash and bulk CRUD behavior require BRD verification | Implement and test server-side | Phase 1+ | M |
| BRL-15 | Required | Missing | Original: Missing | No centralized server policy found | Implement and test server-side | Phase 1+ | M |
| BRL-16 | Required | Partial | Original: Partial or missing | CSP and validation exist; markdown rendering needs audit | Implement and test server-side | Phase 1+ | M |
| BRL-17 | Required | Partial | Original: Partial or missing | Cookie vs bearer API policy needs public API implementation | Implement and test server-side | Phase 1+ | M |
| BRL-18 | Required | Missing | Original: Missing | No centralized server policy found | Implement and test server-side | Phase 1+ | M |
| BRL-19 | Required | Missing | Original: Missing | No centralized server policy found | Implement and test server-side | Phase 1+ | M |
| BRL-20 | Required | Missing | Original: Missing | Task delete/trash and bulk CRUD behavior require BRD verification | Implement and test server-side | Phase 1+ | M |
| BRL-21 | Required | Missing | Original: Missing | Task delete/trash and bulk CRUD behavior require BRD verification | Implement and test server-side | Phase 1+ | M |
| BRL-22 | Required | Missing | Original: Missing | No centralized server policy found | Implement and test server-side | Phase 1+ | M |
| BRL-23 | Required | Partial | Original: Partial or missing | Central requireUser and requireWorkspaceRole middleware exist | Implement and test server-side | Phase 1+ | M |
| BRL-24 | Required | Partial | Original: Partial or missing | Workspace soft-delete/restore implemented; purge worker remains | Implement and test server-side | Phase 1+ | M |
| BRL-25 | Required | Partial | Original: Partial or missing | No centralized server policy found | Implement and test server-side | Phase 1+ | M |
| BRL-26 | Required | Partial | Original: Partial or missing | Password and workspace policy defaults need an admin policy model | Implement and test server-side | Phase 1+ | M |

## Acceptance scenarios — T-01 to T-19

| ID | BRD status | ACTUAL status | Original code | Evidence | Gap | Phase | Effort |
|---|---|---|---|---|---|---|---|
| T-01 | Scenario | Missing | Original: Not present | No matching automated scenario yet | Add API/Playwright scenario and implementation | Phase 1+ | M |
| T-02 | Scenario | Missing | Original: Not present | No matching automated scenario yet | Add API/Playwright scenario and implementation | Phase 1+ | M |
| T-03 | Scenario | Missing | Original: Not present | No matching automated scenario yet | Add API/Playwright scenario and implementation | Phase 1+ | M |
| T-04 | Scenario | Missing | Original: Not present | No matching automated scenario yet | Add API/Playwright scenario and implementation | Phase 1+ | M |
| T-05 | Scenario | Missing | Original: Not present | No matching automated scenario yet | Add API/Playwright scenario and implementation | Phase 1+ | M |
| T-06 | Scenario | Missing | Original: Not present | No matching automated scenario yet | Add API/Playwright scenario and implementation | Phase 1+ | M |
| T-07 | Scenario | Missing | Original: Not present | No matching automated scenario yet | Add API/Playwright scenario and implementation | Phase 1+ | M |
| T-08 | Scenario | Missing | Original: Not present | No matching automated scenario yet | Add API/Playwright scenario and implementation | Phase 1+ | M |
| T-09 | Scenario | Missing | Original: Not present | No matching automated scenario yet | Add API/Playwright scenario and implementation | Phase 1+ | M |
| T-10 | Scenario | Missing | Original: Not present | No matching automated scenario yet | Add API/Playwright scenario and implementation | Phase 1+ | M |
| T-11 | Scenario | Missing | Original: Not present | No matching automated scenario yet | Add API/Playwright scenario and implementation | Phase 1+ | M |
| T-12 | Scenario | Missing | Original: Not present | No matching automated scenario yet | Add API/Playwright scenario and implementation | Phase 1+ | M |
| T-13 | Scenario | Missing | Original: Not present | Workspace typed-name deletion is implemented; restore test remains | Add API/Playwright scenario and implementation | Phase 1+ | M |
| T-14 | Scenario | Missing | Original: Not present | No matching automated scenario yet | Add API/Playwright scenario and implementation | Phase 5+ | M |
| T-15 | Scenario | Missing | Original: Not present | No matching automated scenario yet | Add API/Playwright scenario and implementation | Phase 5+ | M |
| T-16 | Scenario | Missing | Original: Not present | No matching automated scenario yet | Add API/Playwright scenario and implementation | Phase 5+ | M |
| T-17 | Scenario | Missing | Original: Not present | Member and last-owner behavior partly tested | Add API/Playwright scenario and implementation | Phase 1 | M |
| T-18 | Scenario | Missing | Original: Not present | Member and last-owner behavior partly tested | Add API/Playwright scenario and implementation | Phase 1 | M |
| T-19 | Scenario | Missing | Original: Not present | Bearer public API is not implemented | Add API/Playwright scenario and implementation | Phase 5 | M |

## Extra / undocumented behavior (keep)

- Close-out daily checklist fields and workstream/owner option lists.
- Local theme/view/sidebar persistence.
- Polling sync every four seconds.
- Placeholder task cleanup and task numbering.
- Excel export in the browser.
- Legacy task/subtask generic JSON collections, retained for migration compatibility.
