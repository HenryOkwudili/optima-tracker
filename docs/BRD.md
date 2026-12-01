# Cortex Tracker: Business and Product Requirements Document

**Version 2.2 · 1 December 2026 · Draft for review · Classification: Restricted**

> Machine-readable copy of the BRD/PRD PDF for use by developers and coding agents. The PDF is the approved source; this file is a faithful conversion. Diagrams in sections 9.1 and 9.3 are redrawn as Mermaid; the data dictionary in section 9.4 is rebuilt as one table per database table. `requirements.csv` lists all 171 functional requirements (ID, module, requirement, priority, status, acceptance criteria).

## Document control

| Item | Detail |
|---|---|
| Document | Business & Product Requirements Document |
| Product | Cortex Tracker |
| Version | 2.2 |
| Date | 1 December 2026 |
| Status | Draft for review |
| Product owner | (blank in the source) |
| Audience | Product owner, sponsors, engineering, design, QA, security and operations |

### Revision history

| Version | Date | Author | Change |
|---|---|---|---|
| 1.0 | 24 November 2026 | Product | First draft |
| 2.0 | 25 November 2026 | Product | Rewritten for developers: capability list, detailed specifications, business rules, data dictionary, API reference, screens and test scenarios. |
| 2.1 | 30 November 2026 | Product | Corrected 34 points from the inconsistency log (Appendix E). |
| 2.2 | 1 December 2026 | Product | Product owner decisions applied and built: only Admins create workspaces, workspaces are deleted only by an Admin, West Africa Time by default, strong passwords with a generator, Shift+Arrow keys. |

### How to read this document

- **Status:** Built = in the product now and tested; Partial = present with a known limitation; Planned = not built yet.
- **Priority:** Must = the product is not useful without it; Should = important, not blocking; Could = valuable if capacity allows; Won't = left out on purpose (none today).
- **Where to look:** capabilities section 3; requirements section 6; rules section 7; data and API section 9.

# 1 Executive summary

Cortex Tracker is a work-management platform: tasks, boards, sprints, timelines, collaboration, automation and reporting in one fast product that a small team can deploy in minutes and own completely. A development team can build the whole product from this document, to the level of professional work-management products.

**22 171 75 4 92** capability numbered built (44%) partly built planned (54%) modules requirements

### WHAT EXISTS AND WHAT REMAINS

- **The foundation is built and verified.** Accounts and roles, workspaces and invitations, projects, tasks with subtasks, dependencies and recurrence, custom fields, six views (list, board, backlog and sprints, timeline, calendar, daily), filters and saved views, comments, mentions, notifications by app and email, file attachments, sprints with burndown, Excel export and a home dashboard.

- **Quality evidence exists.** 77 automated API and logic tests and 17 browser scenarios run on every change; every main screen has no automated accessibility findings in light and dark themes (a manual screen-reader audit is still to do); a 10,000-task project is usable in about 0.3 seconds.

- **What remains** is concentrated in automation, a public API and integrations, import, reporting and time tracking, security controls for large organisations, richer task structure (types, multiple assignees, templates, trash) and assisted features. Each is fully specified in section 6.

- **The application is named Cortex Tracker** in the interface, emails, page titles and package.

### HOW A DEVELOPER SHOULD USE THIS DOCUMENT

- **Section 3** states the standard of capability the finished product must reach and what is built today.

- **Section 6** lists every requirement with an identifier, priority, status and acceptance criterion, and gives a detailed specification (triggers, scopes, rules, formulas, limits) for each module not yet built.

- **Section 7** gives the business rules, state machines and notification rules that every module must obey.

- **Section 9** holds the data dictionary and API reference taken from the running code, and the tables to add.

- **Sections 10 and 11** give screens, interface standards, and the acceptance scenarios that prove the product works.

- Work in the priority order of each module (Must, then Should, then Could) and follow the dependency map in section 5.2.
# 2 Business context

## 2.1 Problem statement

- Teams track work across spreadsheets, chat threads, email and several tools, so nobody can see in one place what is late, blocked or next.

- Professional work-management products solve this but bring cost, complexity or restrictive plans.

- Programme teams, such as a close-out programme, need daily checklists, ownership and escalation, and outgrow a simple tracker.

- Organisations that must own their data or run in their own environment have few modern, low-effort options.

## 2.2 Vision and positioning

For teams that have outgrown spreadsheets and scattered tools, Cortex Tracker is a workmanagement product that covers planning, doing and reporting in one place. It installs in minutes and keeps your data in your own database.

|**DIFFERENTIATOR**|**WHAT IT MEANS**|**EVIDENCE**|
|---|---|---|
|**Fast with large projects**|A 10,000-task project becomes usable in about 0.3 seconds; list and board render in windows so the interface stays responsive.|Evidence in hand (benchmarked)|
|**Simple to run**|One Node service and one PostgreSQL database; self-host or managed hosting; no separate search, queue or file services required to start.|Evidence in hand|
|**Ready to use**|Default statuses, views and roles, so a team can start work before changing any settings.|Hypothesis: to validate with pilot teams|
|**Accessible and** **keyboard-first**|Command palette, shortcuts, keyboard alternatives to every drag-and-drop, WCAG AA scans in CI.|Evidence in hand|
|**Own your data**|Data in the customer's own database; full export and deletion tooling planned (FR-IMP-05).|Partly delivered|

## 2.3 Business requirements

Business requirements (BR) state why the product exists. Functional requirements in section 6 trace back to them (Appendix B).

|**ID**|**REQUIREMENT**|**RATIONALE**|**MEASURE OF SUCCESS**|
|---|---|---|---|
|`BR-01`|**One place to plan, track**|Replace spreadsheets, chat threads and scattered|Teams run their weekly planning and|
||**and report work**|tools with a single system of record for projects, tasks and decisions.|status reporting entirely in Cortex Tracker.|
|`BR-02`|**A complete work-**|Tasks, views, agile planning, collaboration,|Every capability in section 3 is i   i|
||**management capability** **set**|automation, integrations, reporting and administration that teams need to plan and deliver work from start to finish, at the level of professional work-management products.|specified, built and verified against its acceptance criteria.|
|`BR-03`|**Fast and simple to adopt**|Setup in minutes, first task in minutes, and a responsive interface that stays fast on large projects.|Median time to first task under 5 minutes; a 10,000-task project usable in under 1 second.|
|`BR-04`|**Secure and auditable by** **default**|Role-based access, strong sign-in, and large-organisation controls (SSO, two-factor, audit log, private projects) before selling to large organisations.|Independent penetration test with no open high findings; SSO and the audit log are in use.|
|`BR-05`|**Low cost of ownership**|Deployable by a small team on commodity hosting (one Node service and PostgreSQL) without specialist operations staff.|Production deployment in under 30 minutes by a non-specialist following the README.|
|`BR-06`|**Accessible to everyone**|Usable with keyboard and assistive technology such as screen readers; meets WCAG 2.1 level AA.|No automated scan findings of serious or critical level on any main screen, checked on every change, plus a manual keyboard and screen-reader audit before general availability.|
|`BR-07`|**Easy to switch to**|Import from other work-management tools and from CSV so adoption does not mean re-keying work.|A 1,000-task project imported with field mapping in under 15 minutes.|
|`BR-08`|**Fits the customer's stack**|A public API, webhooks (messages sent to other systems when something changes) and built-in links to chat, code and calendar tools.|Public API with documented scopes; Slack, Teams and GitHub integrations generally available.|
|`BR-10`|**Reachable from** **anywhere and helped** **where wanted**|People can do their daily work from a phone, and administrators can switch on assisted features (summaries, drafts, suggestions) for the workspace.|Daily work possible at 360 px width; assisted features off until an administrator enables them.|
|`BR-09`|**Continuity with the** **close-out programme**|Existing close-out data and the daily checklist workflow carry over without loss.|All legacy tasks, subtasks, owners and dates imported (delivered).|

## 2.4 Success metrics

Targets are proposals for the product owner to confirm. Baselines are marked "not yet measured" where no users have used the product at scale.

|**METRIC**|**DEFINITION**|**BASELINE TODAY**|**TARGET**|
|---|---|---|---|
|**Activation**|Share of invited users who create or complete a task within 7 days|Not yet measured|≥**80%**|
|**Time to first task**|Median minutes from sign-up to first task created|Not yet measured|**< 5 min**|
|**Weekly active ratio**|Weekly active members ÷ total members in active workspaces|Not yet measured|≥**60%**|
|**Workspace** **retention**|Workspaces still active 90 days after creation|Not yet measured|≥**80%**|
|**Task throughput**|Tasks completed per active member per week|Not yet measured|**Rising over time**|
|**Responsiveness**|p95 API latency for task and board requests|28–114 ms per page of tasks at 20,000 tasks (single instance, local database)|**< 300 ms p95 in** **production**|
|**Availability**|Monthly uptime of the hosted service|Not yet measured|≥**99.5%**|
|**Accessibility**|Serious or critical automated findings on main|0 (light and dark themes)|**0 on every change**|
||screens|||
|**Satisfaction**|Net Promoter Score from in-app survey|Not yet measured|≥**40**|
# 3 Capability standard

This is the standard the finished product must meet, by area. "Built" means present and verified today; "To build" means fully specified in section 6 but not yet in the product. A capability is complete only when every requirement behind it in section 6 passes its acceptance criterion.

## 3.1 Work management

|**CAPABILITY**|**WHAT "COMPLETE" MEANS**|**TODAY**|
|---|---|---|
|**Tasks with subtasks, priority,** **labels, assignee, dates,** **estimate**|Every field editable inline; history of every change; bulk edit; markdown description with checklists.|Built|
|**Task dependencies**|Blocks, blocked by, related, duplicates; loop protection; blocked badge; dependency-aware rescheduling.|Partly built|
|**Recurring tasks**|Daily, weekday, weekly, fortnightly, monthly now; custom weekday sets, nth weekday, end rules and holiday skipping.|Partly built|
|**Custom fields**|Text, number, date, choice, checkbox now; multi-select, people, URL, currency, progress, formula; shown as columns; usable in filters, grouping and automations.|Partly built|
|**Multiple assignees**|Several owners on one task, each notified, each seeing the task in My Tasks.|To build|
|**Task types and hierarchy**|Task, bug, story and epic types with type-specific fields; nested subtasks with progress roll-up.|To build|
|**Templates, duplicate, move,** **trash**|Task and project templates; duplicate; move between projects; 30-day trash with restore.|To build|

## 3.2 Views

|**CAPABILITY**|**WHAT "COMPLETE" MEANS**|**TODAY**|
|---|---|---|
|**List, board, backlog, calendar,**|All six views share filters, grouping, sort and saved views; each has a|Built|
|**daily, timeline**|keyboard path.||
|**Table view**|Configurable, resizable, reorderable columns with a frozen first column and inline editing.|To build|
|**Swimlanes and WIP limits**|Board lanes by assignee or priority; per-column limits with warning.|To build|
|**Workload and capacity**|Planned effort against capacity per person per week; overload flags.|To build|
|**Roadmap across projects**|One timeline across projects with milestones and a combined status.|To build|

## 3.3 Agile planning

|**CAPABILITY**|**WHAT "COMPLETE" MEANS**|**TODAY**|
|---|---|---|
|**Backlog and sprints**|Create, plan, start, complete sprints; carry-over choice; story points;|Built|
||completed sprints frozen.||
|**Burndown**|Points or tasks against an ideal line; frozen at completion.|Built|
|**Velocity, burn-up, cumulative**|Sprint report across recent sprints; mid-sprint scope changes marked.|To build|
|**flow, scope change**|||
|**Configurable workflows**|Allowed status transitions per project and per task type with required fields on transition.|To build|

## 3.4 Collaboration

|**CAPABILITY**|**WHAT "COMPLETE" MEANS**|**TODAY**|
|---|---|---|
|**Comments, mentions,** **watchers, activity**|Markdown, edit and delete, autocomplete mentions, automatic watching, task and workspace feeds.|Built|
|**Instant updates and presence**|WebSocket push under 1 second; who is viewing a task; typing indicators on comments.|To build|
|**Docs**|Pages in a tree with formatting, version history and links to tasks.|To build|
|**Goals**|Objectives with measurable results linked to tasks; progress calculated.|To build|
|**Forms and intake**|Public or internal forms that create tasks with mapped fields.|To build|

## 3.5 Search

|**CAPABILITY**|**WHAT "COMPLETE" MEANS**|**TODAY**|
|---|---|---|
|**Search, filters, saved views,**|Per-project search, multi-field filters, shared saved views, global palette.|Built|
|**command palette**|||
|**Workspace full-text search and**|Ranked search over tasks, comments, files and people; structured|Partly built|
|**query language**|queries. Today a search box matches task titles and keys across projects.||

## 3.6 Automation and integration

|**CAPABILITY**|**WHAT "COMPLETE" MEANS**|**TODAY**|
|---|---|---|
|**Automation rules**|Trigger, conditions, actions; run log; loop protection; per-project and workspace scope.|To build|
|**Public API and webhooks**|Personal and service tokens with scopes; versioned REST API; signed webhooks with retries.|To build|
|**Chat, code and calendar** **integrations**|Messages to chat channels, task links from code changes, calendar feeds.|To build|
|**Import and export**|Excel export now; CSV and tool-specific import with mapping and dry run; full workspace export.|Partly built|

## 3.7 Insight

|**CAPABILITY**|**WHAT "COMPLETE" MEANS**|**TODAY**|
|---|---|---|
|**Home dashboard**|My work, project progress, workload, activity.|Built|
|**Custom dashboards and**|Widgets for status, workload, cycle time, throughput; scheduled email|To build|
|**reports**|reports; export.||
|**Time tracking**|Timer and manual entries, estimates versus actuals, timesheets.|To build|
|**AI assistance**|Summaries, draft text and suggestions, switched on by an administrator and logged.|To build|

## 3.8 Security and administration

|**CAPABILITY**|**WHAT "COMPLETE" MEANS**|**TODAY**|
|---|---|---|
|**Roles and permissions**|Four workspace roles now; guests, private projects, per-project roles and custom roles.|Partly built|
|**Sign-in protection**|Password sign-in with hashing, rate limits and reset now; two-factor, SSO, session management, verification and lockout.|Partly built|
|**Audit log**|Immutable record of sign-in, membership and administrative actions with search and export. Today the activity feed records task, project and member changes only; the audit log is to build.|To build|
|**Data protection**|Export, deletion, retention settings and data-processing documentation.|To build|

## 3.9 Platform

|**CAPABILITY**|**WHAT "COMPLETE" MEANS**|**TODAY**|
|---|---|---|
|**Responsive web and** **accessibility**|Works from 360 px; WCAG 2.1 AA; keyboard complete.|Built|
|**Self-hosted deployment**|One service and one database; documented environment variables.|Built|
|**Mobile**|Installable web app with notifications now planned; native apps decided later.|To build|
**4 Users, roles and permissions**

# 4 Users, roles and permissions

## 4.1 Personas

|**PERSONA**|**GOAL**|**PAIN TODAY**|**WHAT THEY USE**|
|---|---|---|---|
|**Programme or project** **manager**|Plans work, tracks progress, reports to stakeholders.|Status lives in spreadsheets and email; hard to see what is late or blocked.|Timeline, dashboards, due-date views, daily checklist, Excel export, notifications.|
|**Team member** **(contributor)**|Does the work; needs to know what to do next.|Updates in several tools; surprise assignments; lost context.|My Tasks, board, comments and mentions, inbox, keyboard shortcuts.|
|**Engineering or** **product lead**|Runs sprints and keeps the backlog healthy.|Planning overhead; unclear scope changes; weak burndown visibility.|Backlog, sprints, story points, burndown, dependencies, saved views.|
|**Workspace** **administrator**|Owns access, setup and compliance.|Onboarding friction; password resets; unclear who can see what.|Invitations, roles, reset links, project settings, custom fields, audit (planned).|
|**Executive** **stakeholder**|Needs a clear picture without operating the tool.|Chasing updates; inconsistent reports.|Read-only (Viewer) access, Home dashboard, project progress, exports.|

## 4.2 Role model and permission matrix

Roles apply per workspace and are enforced on every request. A workspace always has at least one Owner.

|**CAPABILITY**|**VIEWER**|**MEMBER**|**ADMIN**|**OWNER**|
|---|---|---|---|---|
|View projects, tasks, comments and files|✓|✓|✓|✓|
|Create and edit tasks, comment, attach files|–|✓|✓|✓|
|Plan sprints, create projects and labels|–|✓|✓|✓|
|Delete tasks they created|–|✓|✓|✓|
|Delete a comment they wrote|–|✓|✓|✓|
|Delete any task or comment|–|–|✓|✓|
|Remove a file they uploaded|–|✓|✓|✓|
|Remove anyone else's file|–|–|✓|✓|
|Leave a workspace (the last Owner cannot)|✓|✓|✓|✓|
|Project settings, statuses, custom fields, archive and delete projects|–|–|✓|✓|
|Invite members, remove members who are not Owners, change roles, create password reset links|–|–|✓|✓|
|Remove an Owner|–|–|–|✓|
|See member email addresses|–|–|✓|✓|
|Rename workspace|–|–|✓|✓|
|Create a new workspace (Admin or Owner of an existing one)|–|–|✓|✓|
|Delete a workspace (name typed to confirm)|–|–|✓|✓|
|Appoint or remove Owners|–|–|–|✓|

Planned: guests, private projects, per-project roles and custom roles (FR-WSP-08, 09, 10). When added, a person’s effective permission on a project is the higher of their workspace role and their project role, except for private projects, where only project members have access.
**5 Product scope and build order**

# 5 Product scope and build order

## 5.1 Scope

### IN SCOPE

- Work management: workspaces, projects, tasks, subtasks, dependencies, custom fields, recurrence.

- Planning and views: list, board, backlog and sprints, timeline, calendar, daily checklist, dashboards.

- Collaboration: comments, mentions, watchers, activity, notifications (in-app and email), files.

- Administration: roles, invitations, sign-in security, audit and large-organisation controls.

- Automation, public API, webhooks and first-party integrations.

### OUT OF SCOPE

   - Real-time chat or video meetings (integrate with chat tools instead).

   - Whiteboard and diagramming canvas.

   - Full CRM, helpdesk or ITSM suites (intake forms and automation cover light cases).

   - Native desktop clients (web and mobile only).

   - Marketplace for third-party paid apps (an app directory is a later consideration).

   - Accounting, invoicing and payroll.

- Import, export and data portability.

- Insight: reports, workload, time tracking, goals, docs and forms.

- Assistive AI features, opt-in and administrator

- controlled.

## 5.2 Module dependency map

A module can be built once the modules it depends on exist. Within a module, build Must requirements first, then Should, then Could.

|**MOD**|**ULE**|**BUILD AFTER**|**WHY**|
|---|---|---|---|
|`FND`|Foundations|none|Foundations built first: event log (every change recorded as an event), workspace time zone, central permission checks, background job queue, audit log writer|
|`AUT`|Accounts and authentication|none|Identity comes first|
|`WSP`|Workspaces, members and invitations|AUT, FND|Membership needs accounts; time zone is a workspace setting|
|`PRJ`|Projects, statuses and labels|WSP|Projects live in workspaces|
|`TSK`|Tasks|PRJ|Tasks live in projects|
|`REL`|Subtasks, dependencies and recurrence|TSK|Subtasks, relations, recurrence act on tasks|
|`FLD`|Custom fields|PRJ, TSK|Fields belong to projects and hold task values|
|`VWS`|Views|TSK, FLD|Views render tasks and fields; workload view also needs TIM|
|`SPR`|Sprints and agile planning|PRJ, TSK|Sprints group tasks; sprint capacity also needs TIM|
|`SRC`|Search, filters and saved views|TSK, FLD|Filters and queries cover fields|
|**MODULE**|**BUILD AFTER**|**WHY**|
|---|---|---|
|`COL`Collaboration|TSK|Comments and activity attach to tasks|
|`NTF`Notifications and email|COL, TSK, FND|Notifications come from events; reminders need the time zone|
|`FIL`Files and links|TSK|Files attach to tasks|
|`TIM`Time tracking and capacity|TSK, WSP|Time is logged on tasks; capacity uses workspace settings|
|`IMP`Import and export|PRJ, TSK, FLD|Import creates tasks and values|
|`INT`Integrations and public API|FND|The API and webhooks expose the event log|
|`AUTO`Automation and workflows|TSK, FLD, NTF, INT, FND|Rules react to events, run on the job queue and use the time zone for schedules|
|`RPT`Dashboards and reporting|TSK, SPR, TIM|Reports aggregate tasks, sprints and time; time widgets wait for TIM|
|`DOC`Docs, goals and forms|WSP, SRC|Pages need workspaces and search|
|`ADM`Security and administration|AUT, WSP, FND|Policies govern sign-in and membership; the audit log writer takes events from every module, so each module writes audit events as it is built|
|`AI`AI-assisted work (exploratory)|SRC, COL|Assistance reads what search and comments hold|
|`MOB`Mobile experience|VWS, NTF|Installable app, push and offline need the views and notifications|
|`BRN`Brand and platform housekeeping|none|Naming is independent|

Priorities: **Must** is required for the product to be useful; **Should** is important but not blocking; **Could** is valuable if capacity allows; **Won't** is reserved for items deliberately left out of the current plan (none are listed today).
# 6 Functional requirements

Each requirement has an identifier, a priority (Must, Should, Could, Won't), a status (Built, Partial, Planned) and an acceptance criterion a tester can verify. "Built" means present and verified in the current product. Modules not yet built carry a detailed specification after their table.

## 6.1 Accounts and authentication

People can sign in safely, recover access without help, and administrators can raise the security bar as customers demand it.

Prefix `FR-AUT` · 9 of 15 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-AUT-01`|Sign in with email and password; passwords are stored only as salted slow hashes and must be at least 12 characters (see FR-AUT-15).|Must|Built|Wrong email and wrong password give the same message and similar response time.|
|`FR-AUT-02`|First-run setup creates the owner and workspace; afterwards sign-up requires an invitation.|Must|Built|A second visitor without an invite cannot create an account.|
|`FR-AUT-03`|Sessions use a random token in an HttpOnly, SameSite cookie (Secure in production), 30 days with sliding renewal; sign out ends the session.|Must|Built|Token stored only as a hash; expired or revoked sessions return 401.|
|`FR-AUT-04`|Forgot password by email: single-use link valid for 1 hour; the response never reveals whether an account exists; resetting signs out every other session.|Must|Built|Same response for known and unknown email; link works once.|
|`FR-AUT-05`|Administrators can create a one-time reset link (24 hours) when email is unavailable; the action is recorded.|Should|Built|Link works once; appears in the activity feed.|
|`FR-AUT-06`|Change password with the current password; other devices are signed out.|Must|Built|Old sessions return 401 after change.|
|`FR-AUT-07`|Profile: display name, avatar colour, theme (auto, light, dark), and email-notification opt-out.|Should|Built|Changes persist across devices.|
|`FR-AUT-08`|Rate limiting on sign-in, sign-up and reset requests per address.|Must|Built|Excess attempts return 429 with Retry-After.|
|`FR-AUT-09`|Cross-site request protection: writes from another origin are rejected.|Must|Built|Request with foreign Origin returns 403.|
|`FR-AUT-10`|Two-factor authentication (authenticator app) with recovery codes; administrators can require it for all members.|Should|Planned|Required 2FA blocks access until enrolled.|
|`FR-AUT-11`|Single sign-on with SAML 2.0 and OpenID Connect, just-in-time provisioning and enforced domains.|Should|Planned|Members of a verified domain can only sign in through the identity provider.|
|`FR-AUT-12`|Account security page: list active sessions and devices, revoke any, view sign-in history.|Could|Planned|Revoked session fails on its next request.|
|`FR-AUT-13`|Email verification for new accounts and account lockout after repeated failures.|Should|Planned|Unverified accounts cannot accept invitations.|
|`FR-AUT-14`|SCIM provisioning and deprovisioning from identity providers.|Could|Planned|Deactivated user loses access within 5 minutes.|
|`FR-AUT-15`|Strong passwords, in the way a password manager enforces them. The minimum is 12 characters. Common, repetitive, sequence-like and email-based passwords are refused. Every place a password is chosen (first set-up, invitation sign-up, reset, change) shows a strength bar and a "Suggest a strong password" button that fills a random 16-character password containing upper case, lower case, digits and symbols, and the field accepts paste and password-manager autofill. Still to build: refusal of passwords found in known breaches (checked by sending only the first five characters of the password's SHA-1 hash to a breach-check service), a warning when a password was used before, and an administrator setting that raises the minimum or sets expiry.|Should|Partial|A password under 12 characters, or on the refused list, is rejected by the server with a plain message; the suggestion button fills a 16- character password rated Very strong; the minimum can be raised but never lowered below 12.|

## 6.2 Workspaces, members and invitations

A workspace is the security and billing boundary. Admins control who joins and what they can do. Prefix `FR-WSP` · 6 of 12 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-WSP-01`|A user can belong to several workspaces and switch between them; workspaces are fully isolated. Only an Admin or Owner of an existing workspace can create a new workspace, and becomes its Owner; the very first account is created at set-up. A person with no workspace cannot create one and must be invited.|Must|Built|Resources in other workspaces return 404; a Member or Viewer who tries to create a workspace is refused.|
|`FR-WSP-02`|Four roles (Owner, Admin, Member, Viewer) enforced on every request (see section 4.2).|Must|Built|Each permission in the matrix verified by automated tests.|
|`FR-WSP-03`|Invite by email: single-use link bound to the invited address, role chosen, valid 14 days, emailed automatically when email is configured, otherwise shown once to the admin.|Must|Built|Link works once; another account cannot use it.|
|`FR-WSP-04`|Accept an invitation as a new or an existing account.|Must|Built|Existing account sees a pending-invite prompt.|
|`FR-WSP-05`|Placeholder members: imported names can be claimed by an invitation so history stays attached to the real person.|Should|Built|Tasks of the placeholder move to the new account.|
|`FR-WSP-06`|Change a member's role, remove a member (their tasks become unassigned), or leave. Admins can remove members who are not Owners; only an Owner can remove an Owner; any member can leave; a workspace always keeps at least one Owner.|Must|Built|Demoting or removing the last owner is refused.|
|`FR-WSP-07`|Rename and delete a workspace. A workspace is never deleted automatically (no expiry, no inactivity clean-up, no removal when its last project is deleted); it is deleted only when an Admin or Owner chooses Delete and types its name. Required in addition: after that, access ends at once and the workspace can be restored for 14 days before it is purged (rule BRL-24). Today deletion is immediate and permanent once confirmed.|Must|Partial|Nothing in the system deletes a workspace except that explicit action; deletion without the exact name is refused; a deleted workspace can be restored within 14 days (to build).|
|`FR-WSP-08`|Guests: external collaborators restricted to chosen projects, with their own seat type.|Should|Planned|A guest cannot see any project they were not added to.|
|`FR-WSP-09`|Private projects and per-project membership and roles.|Should|Planned|Non-members cannot find a private project, even by search.|
|`FR-WSP-10`|Custom roles built from a permission list.|Could|Planned|Custom role limits match its permission set.|
|`FR-WSP-11`|Workspace time zone, set to West Africa Time (Africa/Lagos, UTC+1, no daylight saving) by default and changeable by an Admin. A due time is a clock time read in the workspace time zone; reminders, scheduled automations and scheduled reports run in it.|Must|Planned|A new workspace has Africa/Lagos; a task due at 17:00 is due at 17:00 in the workspace zone for every viewer; scheduled items fire at the zone's local time.|
|`FR-WSP-12`|Other workspace settings: working days, default project template, branding.|Could|Planned|Settings apply to new projects and to emails and exports.|

## 6.3 Projects, statuses and labels

Projects hold the work. Teams shape statuses and labels to match how they actually work. Prefix `FR-PRJ` · 6 of 9 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-PRJ-01`|Create a project with name, 2–8 character key, colour, description and lead; default statuses are created.|Must|Built|Duplicate keys in a workspace are refused.|
|`FR-PRJ-02`|Tasks are numbered KEY-n, unique within a project and never reused.|Must|Built|Concurrent creates never share a number.|
|`FR-PRJ-03`|Statuses: add, rename, recolour, reorder, assign a category (To do, In progress, Done) and delete with reassignment; a project always keeps an open and a done status.|Must|Built|Deleting a status in use requires choosing a destination.|
|`FR-PRJ-04`|Labels: members create; admins rename, recolour and delete; names unique ignoring case.|Must|Built|Deleting a label removes it from all tasks.|
|`FR-PRJ-05`|Archive and restore: archived projects are read-only everywhere.|Must|Built|Every write returns a clear "archived" error.|
|`FR-PRJ-06`|Delete a project with the name typed to confirm; everything inside is deleted.|Must|Built|Wrong name refuses.|
|`FR-PRJ-07`|Project templates and duplicate project (statuses, fields, labels, optional sample tasks).|Should|Planned|Duplicate preserves statuses, fields and labels.|
|`FR-PRJ-08`|Folders or spaces to group projects, and favourites.|Could|Planned|Sidebar shows grouped projects and pinned favourites.|
|`FR-PRJ-09`|Project overview page with health, milestones and status updates.|Could|Planned|Weekly status update can be posted and read by all members.|

## 6.4 Tasks

The task is the unit of work. Creating, finding and updating one must take seconds.

Prefix `FR-TSK` · 9 of 16 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-TSK-01`|Create a task from the dialog, a list quick-add row, a|Must|Built|Each entry point creates a task in|
||board column, a calendar day, the command palette or the N shortcut.|||the right project and status.|
|`FR-TSK-02`|Fields: title (300 characters), description, status, priority (Urgent, High, Medium, Low, None), assignee, reporter, labels, start date, due date and time, estimate, story points.|Must|Built|All fields editable inline in the task panel.|
|`FR-TSK-03`|Validation: start not after due; due time needs a due date; assignee must be a workspace member.|Must|Built|Invalid combinations return a clear message.|
|`FR-TSK-04`|Task panel with inline editing, copyable link, watch toggle and delete; opens from a URL and closes with Escape.|Must|Built|Panel state is shareable by link.|
|`FR-TSK-05`|Markdown in descriptions and comments (headings, lists, code, quotes, links, task lists); checklists can be ticked in place; HTML is never interpreted and only http, https and mailto links are active.|Must|Built|Script and javascript: links render as inert text.|
|`FR-TSK-06`|Bulk actions: select many tasks to change status, priority, assignee, due date, sprint or labels, or delete.|Should|Built|Bulk changes are all-or-nothing.|
|`FR-TSK-07`|Deletion rules: members delete tasks they created, admins delete any; subtasks, comments and files go with the task.|Must|Built|A member cannot delete another person's task.|
|`FR-TSK-08`|Edit-conflict detection: if someone else changed the same title or description, the editor chooses to keep theirs or overwrite.|Should|Built|Different fields never conflict; the base is captured when editing starts.|
|`FR-TSK-09`|History: every change records who, what and before/after values, shown on the task and in feeds.|Must|Built|Field changes appear in order with names, not ids.|
|`FR-TSK-10`|Multiple assignees per task. Every assignee must be a workspace member; every assignee is notified; the "assigned to me" filter, My Tasks, workload and the API all use the full list. A migration copies each existing single assignee into the list, and the old column is kept read-only for one version before removal.|Should|Planned|All assignees are notified and see the task in My Tasks; existing tasks keep their assignee after migration.|
|`FR-TSK-11`|Task types (task, bug, story, epic) with type-specific fields and workflows.|Should|Planned|Type can change the available fields and statuses.|
|`FR-TSK-12`|Epics and subtasks nested up to 5 levels deep. Progress on a parent counts Done descendants as a share of all descendants; estimates and story points are the sum of the descendants.|Should|Planned|Parent shows aggregate progress of all descendants; a sixth level is refused.|
|`FR-TSK-13`|Duplicate a task; save and apply task templates.|Should|Planned|Duplicate copies fields, labels and subtasks.|
|`FR-TSK-14`|Move or copy a task to another project, mapping statuses and fields.|Should|Planned|Numbering and history follow the move.|
|`FR-TSK-15`|Trash (soft delete) with 30-day restore and undo. Today deleting a task is permanent and removes its subtasks, comments, files and relations; with trash they are hidden together and come back together, and are purged after 30 days.|Should|Planned|A deleted task can be restored with its comments and files within 30 days.|
|`FR-TSK-16`|Rich-text editor with slash commands and task mentions.|Could|Planned|Typing # inserts a link to another task.|
## 6.5 Subtasks, dependencies and recurrence

Real work has parts, order and rhythm. Cortex Tracker models all three.

Prefix `FR-REL` · 5 of 8 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-REL-01`|Subtasks (one level) with their own status and assignee; progress rolls up on the parent.|Must|Built|Parent shows done/total and a progress bar.|
|`FR-REL-02`|Relations: blocks / blocked by, related to, duplicates; allowed across projects in the same workspace.|Must|Built|Relations visible from both tasks with direction.|
|`FR-REL-03`|A blocking relation that would create a loop is refused, however long the chain.|Must|Built|A→B→C→A is rejected with a clear message.|
|`FR-REL-04`|A Blocked badge shows while any blocker is not done and clears when blockers finish.|Should|Built|Badge appears in list, board and backlog.|
|`FR-REL-05`|Recurring tasks: every day, weekday, week, 2 weeks or month; completing a task creates the next copy exactly once with the same details; month ends are clamped.|Should|Built|31 January repeats to 28 or 29 February; reopening does not duplicate.|
|`FR-REL-06`|Custom recurrence: chosen weekdays, nth weekday of the month, end date or count, skip holidays.|Could|Planned|Series stops after the configured end.|
|`FR-REL-07`|Dependency-aware scheduling: moving a blocker offers to shift dependents; warnings for conflicts.|Should|Planned|Dependent bars shift together when accepted.|
|`FR-REL-08`|Convert a subtask to a task and back.|Could|Planned|History and comments are preserved.|

## 6.6 Custom fields

Teams track what matters to them without engineering involvement. Prefix `FR-FLD` · 4 of 7 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-FLD-01`|Admins define project fields of type text, number, date, choice list or checkbox; names unique ignoring case.|Should|Built|A choice field needs at least one choice.|
|`FR-FLD-02`|Members set values in the task panel; values are validated by type and can be cleared.|Should|Built|Invalid values are refused with the field name in the message.|
|`FR-FLD-03`|Removing a choice clears values that used it; deleting a field removes its values.|Must|Built|No task keeps an invalid value.|
|`FR-FLD-04`|Value changes appear in history and are included in the Excel export.|Should|Built|Export has one column per field.|
|`FR-FLD-05`|Show custom fields as columns in list and table views; filter, group and sort by them.|Must|Planned|A saved view can filter on a field value.|
|`FR-FLD-06`|More types: multi-select, people, URL, currency, progress, formula.|Should|Planned|Formula fields recalculate when inputs change.|
|`FR-FLD-07`|Workspace-level fields and field templates shared across projects.|Should|Planned|Editing a shared field updates every project using it.|
## 6.7 Views

The same work, seen the way each role needs it. Views stay fast and respond to the same filters.

Prefix `FR-VWS` · 7 of 13 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-VWS-01`|List: grouped by status, assignee, priority, label or none; sortable; collapsible groups; quick add; inline status and assignee; selection; renders 100 rows at a time.|Must|Built|A 10,000-task project is usable in under one second.|
|`FR-VWS-02`|Board: columns from statuses; drag cards between and within columns with exact ordering; Shift+Left or Right keyboard moves with spoken announcement; quick add.|Must|Built|Order persists; keyboard users can do everything a mouse can.|
|`FR-VWS-03`|Backlog: sprints and backlog as sections; drag between them; inline story points; per-row sprint menu.|Must|Built|Dropping a task on a sprint assigns it.|
|`FR-VWS-04`|Timeline: bars from start to due date; drag to move, drag edges to resize; dependency arrows; Day, Week and Month zoom; today line; keyboard moves; list of unscheduled tasks.|Should|Built|A 3-day drag changes dates by 3 days.|
|`FR-VWS-05`|Calendar: month grid; drag to reschedule; click a day to add; panel of tasks without dates.|Should|Built|Dropping on a day sets the due date.|
|`FR-VWS-06`|Daily: the close-out checklist for one day with summary strip and "bring unfinished here".|Should|Built|Overdue open tasks move to the chosen day in one action.|
|`FR-VWS-07`|My Tasks across projects grouped Overdue, Today, Upcoming, No date, Done this week; Inbox with reminders.|Must|Built|Checking a task off updates its project.|
|`FR-VWS-08`|Table view with configurable, resizable, reorderable columns and a frozen first column; inline edit.|Should|Planned|Column choices persist per saved view.|
|`FR-VWS-09`|Board swimlanes (by assignee or priority) and work-in-progress limits.|Should|Planned|Exceeding a limit highlights the column.|
|`FR-VWS-10`|Workload view: capacity versus assigned effort per person per week.|Should|Planned|Overloaded people are flagged.|
|`FR-VWS-11`|Gantt extras: critical path and baselines.|Could|Planned|Baseline comparison visible on bars.|
|`FR-VWS-12`|Per-user view preferences (density, columns) and read-only shareable view links.|Could|Planned|A shared link shows data without sign-in only if enabled by an admin.|
|`FR-VWS-13`|Move menu: pressing M on a focused board card or timeline bar opens a menu to pick the new column or date, as a second keyboard route besides the Shift+Arrow keys.|Should|Planned|Every keyboard move can also be done from the menu; no move depends on keys that browsers use for navigation.|

## 6.8 Sprints and agile planning

Engineering and product teams plan in time-boxes and see honestly whether they will finish.

Prefix `FR-SPR` · 6 of 10 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-SPR-01`|Create, edit and delete sprints with name, goal and dates.|Must|Built|End cannot precede start.|
|`FR-SPR-02`|Start a sprint: only one can run per project; missing dates default to two weeks.|Must|Built|Starting a second sprint is refused.|
|`FR-SPR-03`|Assign tasks by drag, menu, new-task dialog or bulk action; subtasks follow their parent.|Must|Built|Tasks can only join planned or active sprints.|
|`FR-SPR-04`|Story points with sprint totals (tasks, done, points).|Must|Built|Totals update as tasks complete.|
|`FR-SPR-05`|Complete a sprint: choose where unfinished tasks go (backlog or a planned sprint); a snapshot is kept; completed sprints are read-only.|Must|Built|Finished work stays with the sprint for the record.|
|`FR-SPR-06`|Burndown chart in points or tasks against an ideal line; frozen on completion.|Should|Built|Chart is readable by screen readers through a text summary.|
|`FR-SPR-07`|Velocity chart and sprint report across the last N sprints (committed versus completed).|Should|Planned|Report exports to PDF and CSV.|
|`FR-SPR-08`|Burn-up and cumulative flow diagrams.|Could|Planned|Flow shows work-in-progress growth by status.|
|`FR-SPR-09`|Scope-change tracking: tasks added or removed after the sprint started.|Should|Planned|Burndown marks mid-sprint scope changes.|
|`FR-SPR-10`|Sprint capacity per person and retrospective template.|Could|Planned|Capacity warns when planned points exceed it.|

## 6.9 Search, filters and saved views

Anything can be found in two keystrokes and any slice of work can be saved and shared. Prefix `FR-SRC` · 5 of 9 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-SRC-01`|Search a project by title and key; matches update as you type.|Must|Built|Searching a key such as WR-3 finds the task.|
|`FR-SRC-02`|Filters: status, assignee (including me and unassigned), priority, label, due date (overdue, today, next 7 days, none), sprint, hide done, show subtasks; combined with AND.|Must|Built|Active filter count is visible and clearable.|
|`FR-SRC-03`|Group by status, assignee, priority, label or none; sort by key, title, priority, due, status, created or updated; ascending or descending.|Must|Built|Choices persist per project.|
|`FR-SRC-04`|Saved views store the tab, filters, grouping and sort; private or shared; owners and admins can delete.|Should|Built|Applying a view restores its filters exactly.|
|`FR-SRC-05`|Command palette (Ctrl or Cmd + K) searches tasks across all projects and runs navigation and actions.|Should|Built|Wildcard characters are treated literally.|
|`FR-SRC-06`|Workspace-wide full-text search with ranking and highlights. Today a search box matches task titles and keys across projects; this adds comments, files and people.|Should|Planned|Search returns relevant results in under 200 ms at 20,000 tasks.|
|`FR-SRC-07`|Advanced query language, for example "assignee = me AND due < today".|Should|Planned|Invalid queries explain what is wrong.|
|`FR-SRC-08`|Filters on custom fields and dates; OR conditions and nested groups.|Should|Planned|Saved views can use OR groups.|
|`FR-SRC-09`|Subscribe to a filter by email or in-app digest.|Could|Planned|Digest lists only new matches.|
## 6.10 Collaboration

Conversation lives next to the work so context is never lost.

Prefix `FR-COL` · 4 of 7 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-COL-01`|Comments in markdown; authors edit their own; authors and admins delete.|Must|Built|Edited comments are marked.|
|`FR-COL-02`|@mentions with autocomplete; mentioned people are notified and start watching.|Must|Built|A longer name never triggers a mention of a shorter one.|
|`FR-COL-03`|Watchers: automatic on create, assign and comment; manual watch and unwatch.|Should|Built|Watchers receive comment and status notifications.|
|`FR-COL-04`|Activity at task, project and workspace level with actor, action and context.|Must|Built|Feed links to each task.|
|`FR-COL-05`|Changes by others appear within about 5 seconds without reloading.|Must|Partial|Delivered by polling; instant push is planned.|
|`FR-COL-06`|Instant updates and presence (who is viewing or typing) over WebSockets.|Should|Planned|Updates arrive in under 1 second.|
|`FR-COL-07`|Threaded replies, reactions and resolve on comments; assign a comment as an action item.|Could|Planned|Resolved threads collapse.|

## 6.11 Notifications and email

People hear about what matters to them, once, in the place they prefer. Prefix `FR-NTF` · 5 of 8 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-NTF-01`|In-app notifications for assignment, mention, comment and status change on watched tasks, and accepted invitations; bell with live unread count and an Inbox page.|Must|Built|Actors are never notified of their own actions.|
|`FR-NTF-02`|Mark notifications read individually or all at once.|Must|Built|Unread count updates immediately.|
|`FR-NTF-03`|Reminders for overdue and due-today tasks in the Inbox.|Should|Built|List is always current without background jobs.|
|`FR-NTF-04`|Email digests: notifications batched into one message per person after a short delay, each linking to its task; per-person opt-out; failed sends retry.|Should|Built|A notification is never emailed twice.|
|`FR-NTF-05`|Invitation and password-reset emails.|Must|Built|Works with any SMTP provider; the app still works without email.|
|`FR-NTF-06`|Granular preferences per event and channel, quiet hours and digest frequency.|Should|Planned|Preferences apply to email, in-app and push independently.|
|`FR-NTF-07`|Due-date reminders by email and push at chosen offsets.|Should|Planned|Reminder fires once at the configured offset.|
|`FR-NTF-08`|Browser and mobile push notifications.|Should|Planned|Push opens the task directly.|
## 6.12 Files and links

Evidence, specs and screenshots sit on the task and are safe to open.

Prefix `FR-FIL` · 4 of 7 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-FIL-01`|Attach files by drag and drop or picker: up to 10 MB each, 25 per task, with a per-workspace storage quota.|Must|Built|Over-limit uploads are refused with a clear message.|
|`FR-FIL-02`|Files download by default; only PNG, JPEG, GIF, WebP and PDF can display inline; SVG and HTML never do; every file is served sandboxed with content sniffing disabled.|Must|Built|An uploaded script file cannot execute in the application origin.|
|`FR-FIL-03`|The person who uploaded a file, or an Admin or Owner, can remove it; uploads and removals appear in history.|Should|Built|Viewers can download but not upload or delete.|
|`FR-FIL-04`|Add named links to external documents (http and https only).|Should|Built|Other schemes are rejected.|
|`FR-FIL-05`|Optional S3-compatible object storage, larger files and malware scanning.|Should|Planned|Files above 10 MB upload with resumable chunks.|
|`FR-FIL-06`|Preview Office documents and PDFs in the panel; file versions.|Could|Planned|Uploading the same name offers a new version.|
|`FR-FIL-07`|Attach from Google Drive, OneDrive, SharePoint and Dropbox.|Could|Planned|Linked files show title and owner.|

## 6.13 Dashboards and reporting

Managers answer "where are we?" without leaving the product or exporting to spreadsheets. Prefix `FR-RPT` · 2 of 6 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-RPT-01`|Home dashboard: my open, due today, overdue and done this week; project progress; team workload; recent activity.|Must|Built|Numbers match the underlying lists.|
|`FR-RPT-02`|Sprint burndown chart.|Should|Built|See SPR-06.|
|`FR-RPT-03`|Custom dashboards with widgets (counts, charts by status, assignee, priority, time), filters and sharing.|Must|Planned|A dashboard can be shared read-only with the workspace.|
|`FR-RPT-04`|Reports: cycle time, lead time, throughput, overdue trend, with export to CSV and PDF.|Should|Planned|Report totals reconcile to task data.|
|`FR-RPT-05`|Portfolio view across projects with status, progress, dates and health.|Should|Planned|Executives see all projects on one page.|
|`FR-RPT-06`|Scheduled report emails.|Could|Planned|Report arrives on the chosen schedule.|

### DETAILED SPECIFICATION: DASHBOARDS AND REPORTS

People answer "where are we, and what is stuck?" without exporting.

**Widgets and definitions**

|**WIDGET**|**DEFINITION**|
|---|---|
|Status breakdown|Count of tasks by status category and by status for a filter|
|Workload|Open tasks and estimated minutes per assignee, split into overdue, due this week and later|
|Burndown and burn-up|Remaining and completed points or tasks per day of a sprint against an ideal line|
|Velocity|Points completed in each of the last N completed sprints against points committed at start|
|Cumulative flow|Tasks per status category per day over a period|
|Cycle time|Time from first entering In progress to first entering Done; shows median and 85th percentile|
|Lead time|Time from creation to first entering Done|
|Throughput|Tasks completed per week|
|Overdue and ageing|Open tasks past due and open tasks by age bucket (under 7, 7 to 30, over 30 days)|
|Time and estimate|Logged time against estimate per project, person or label|

#### Behaviour

A dashboard is a grid of widgets, each with its own filter; dashboards are private or shared with the workspace; a workspace can have up to 25.

Every widget shows its data as a table for screen readers, exports to CSV, and opens the underlying tasks when clicked.

A report can be emailed on a schedule (daily, weekly, monthly) as a PDF and a link; recipients without access receive nothing.

## 6.14 Import and export

Data flows in easily and is never trapped.

Prefix `FR-IMP` · 2 of 6 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-IMP-01`|Excel export per project: tasks, summary, subtasks, sprint, points, repeat and custom fields. The workbook is produced in the browser from the loaded tasks, so it has no server endpoint.|Must|Built|Export opens in Excel with one row per task.|
|`FR-IMP-02`|One-time import of the original close-out data into a project; people become claimable placeholders.|Must|Built|Statuses, numbers, dates, notes and subtasks all carried over.|
|`FR-IMP-03`|CSV import with column mapping, preview and dry run. Export is offered as Excel and as CSV; the CSV export uses the exact columns the import reads.|Must|Planned|A CSV export re-imports to the same project without loss.|
|`FR-IMP-04`|Import from other work-management tools (for example exported JSON or CSV files) with field and status mapping.|Should|Planned|A 1,000-task project imports in under 15 minutes.|
|`FR-IMP-05`|Full workspace export (JSON and CSV archive) and member data deletion.|Should|Planned|Archive contains every task, comment and file.|
|`FR-IMP-06`|Calendar feed (iCal) of a person's tasks.|Could|Planned|Subscribed calendar shows due dates.|
### DETAILED SPECIFICATION: IMPORT AND EXPORT

Moving in and out must be safe, previewed and reversible.

#### Import steps

|**STEP**|**SPECIFICATION**|
|---|---|
|1. Source|CSV upload, or an export file from another work-management tool; up to 20 MB and 50,000 rows|
|2. Mapping|Each source column is mapped to a field, a custom field, a label or ignored; status values are mapped to project statuses; people are matched by email, otherwise created as placeholder members|
|3. Dry run|A report shows how many tasks will be created, skipped and failed, with the first 50 errors and the reason; nothing is written|
|4. Import|Runs in the background in batches with a progress bar; created tasks are tagged with the import id|
|5. Undo|Within 7 days the whole import can be removed in one action; tasks edited since are listed first|

#### Export and portability

Per-project export to Excel and CSV with all fields, custom fields and a summary sheet (Excel today).

Full workspace export as a ZIP of JSON files for projects, tasks, comments, activity and members, with attachments included, for any administrator, logged in the audit log.

Workspace deletion follows rule BRL-24: access ends at once, restore for 14 days, then purge; personal data is gone within 30 days and backups age out within 35 days; the Owner is told by email.

## 6.15 Automation and workflows

Repetitive coordination runs itself so people spend time on the work.

Prefix `FR-AUTO` · 0 of 6 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-AUTO-01`|Rule builder: trigger, conditions, actions. Triggers: task created, status or field changed, assigned, comment added, due date approaching or overdue. Actions: set status, field, assignee or priority; add label; create subtask; comment; notify; move to sprint; call a webhook.|Must|Planned|A rule changes a task within 10 seconds of its trigger.|
|`FR-AUTO-02`|Rule templates, enable and disable, project and workspace scope.|Should|Planned|Templates cover the ten most common rules.|
|`FR-AUTO-03`|Execution log with success, failure and reason; loop guard and rate limits.|Must|Planned|A rule cannot trigger itself endlessly.|
|`FR-AUTO-04`|Scheduled triggers (daily, weekly, monthly).|Should|Planned|Scheduled rules run once per period.|
|`FR-AUTO-05`|Status workflows: allowed transitions, required fields on transition, optional approvers.|Should|Planned|A blocked transition explains what is missing.|
|`FR-AUTO-06`|Approval requests on tasks with approve and reject.|Could|Planned|Decision and approver are recorded in history.|
### DETAILED SPECIFICATION: AUTOMATION RULES

A rule is "when a trigger happens, if conditions are true, do actions". Rules belong to a project or, for administrators, the whole workspace.

#### Triggers

|**TRIGGER**|**FIRES WHEN**|**DATA AVAILABLE TO CONDITIONS AND** **ACTIONS**|
|---|---|---|
|Task created|A task is created by anyone or by import|Every task field, creator|
|Field changed|A chosen field changes (status, assignee, priority, dates, labels, custom field)|Old value, new value, actor|
|Status category entered|A task enters To do, In progress or Done|Task, actor|
|Comment added|A comment is posted|Comment text, author, mentions|
|Due date reached|A task becomes due in N days, today, or overdue (checked every 15 minutes)|Task, days overdue|
|Sprint started or completed|A sprint changes state|Sprint, unfinished tasks|
|Schedule|Daily, weekly or monthly at a time in the workspace time zone|Workspace, project|
|Webhook received|An authorised external system calls the rule URL|Payload fields mapped by the rule|

#### Conditions and actions

|**KIND**|**OPTIONS**|
|---|---|
|Conditions|Field equals, not equals, contains, empty, not empty, greater, less, in list; assignee is or is not; label has; task is overdue; parent exists; combined with AND, OR and nested groups|
|Actions|Set a field; add or remove a label; assign or unassign; move to a status; create a subtask or a task from a template; add a comment; notify a person or watchers; set a due date relative to today or to another date; move to a sprint; call a webhook; post a message to a connected chat channel|
|Guards|A rule cannot trigger itself in a chain longer than 5 steps; at most 100 runs per rule per minute; at most 50 rules per project; a disabled rule never fires; rules run under their own name, so history shows "Automation: rule name" instead of a person|

#### Behaviour

Rules are created and edited by administrators and, if allowed by an administrator setting, by members for their own projects.

Each run records trigger, matched conditions, actions taken and outcome in a run log kept 30 days, visible on the rule.

A rule can be tested against a chosen task before being enabled; the test shows what would change without changing it.

Status workflows are expressed as rules plus allowed transitions: a transition may require fields (for example a resolution) before it is accepted.
## 6.16 Time tracking and capacity

Teams know how long work really takes and whether people are overloaded.

Prefix `FR-TIM` · 0 of 4 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-TIM-01`|Start and stop a timer on a task; add manual time entries; per-person logs.|Should|Planned|Running timer survives page reloads.|
|`FR-TIM-02`|Weekly timesheets with submit, approve and lock.|Could|Planned|Locked periods cannot be edited.|
|`FR-TIM-03`|Estimate versus actual reporting; billable flag and rates.|Could|Planned|Report shows variance per project.|
|`FR-TIM-04`|Capacity planning: working hours, leave and availability with overload warnings.|Should|Planned|Over-allocation is highlighted in the workload view.|

### DETAILED SPECIFICATION: TIME TRACKING AND CAPACITY

Time is recorded against tasks and compared with estimates and capacity.

**Rules**

|**ITEM**|**SPECIFICATION**|
|---|---|
|Entries|Start and stop a timer on a task, or add an entry with date, minutes (1 to 1,440 per entry) and note; one running timer per person|
|Editing|People edit and delete their own entries; administrators edit anyone's; entries in a locked period cannot change|
|Timesheet|Week grid per person by task; submit for approval; managers approve or return with a comment; approved weeks lock|
|Capacity|Hours per day per person and non-working days set per person with workspace defaults; workload view compares assigned estimates with capacity|
|Reports|Time by person, project, task, label and billable flag; export to CSV|

## 6.17 Docs, goals and forms

Context, objectives and intake live beside the tasks they relate to. Prefix `FR-DOC` · 0 of 4 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-DOC-01`|Docs: nested pages, rich text, task links, permissions and version history.|Should|Planned|A doc can embed and link live tasks.|
|`FR-DOC-02`|Goals and OKRs with key results linked to tasks or numeric targets and progress roll-up.|Should|Planned|Progress updates as linked tasks complete.|
|`FR-DOC-03`|Intake forms (internal and public) that create tasks with mapped fields, with spam protection.|Should|Planned|A submission appears as a task in the chosen project.|
|`FR-DOC-04`|Roadmaps: initiatives and milestones across projects.|Should|Planned|Roadmap rolls up from linked epics.|

### DETAILED SPECIFICATION: DOCS, GOALS AND FORMS

Context, objectives and intake sit beside the work.
#### Specification

|**AREA**|**SPECIFICATION**|
|---|---|
|Docs|Pages in a tree (up to 5 levels) inside a workspace or project; formatted text with headings, lists, tables, code, images and task mentions; autosave; version history with restore; page-level view and edit access; full-text searchable; page can be attached to a task|
|Goals|An objective has a title, owner, period and 1 to 10 measurable results; a result is a number target, a percentage, or tasks linked to it; progress is the average of its results; results can update automatically from linked tasks completed|
|Forms|A form belongs to a project, has fields mapped to task fields and custom fields, a default status, assignee and labels; it can be internal or public by link; public forms use a spam check and rate limit; each submission creates a task and records the submitter's answers|

## 6.18 Integrations and public API

Cortex Tracker fits into the tools customers already use.

Prefix `FR-INT` · 0 of 6 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-INT-01`|Public REST API with personal and workspace tokens, scopes, rate limits, versioning and an OpenAPI description.|Must|Planned|Every UI capability has an API equivalent.|
|`FR-INT-02`|Webhooks for task, comment and sprint events with signed payloads, retries and a delivery log.|Must|Planned|Failed deliveries retry with backoff and are visible.|
|`FR-INT-03`|Slack and Microsoft Teams: notifications, create tasks from messages, link previews.|Should|Planned|Creating a task from a message links back to it.|
|`FR-INT-04`|GitHub, GitLab and Bitbucket: link branches, pull requests and commits by task key; transition on merge.|Should|Planned|Merging a pull request moves the task to Done.|
|`FR-INT-05`|Google and Microsoft calendar sync; email-to-task.|Could|Planned|Forwarded email becomes a task with attachments.|
|`FR-INT-06`|Zapier and Make connectors; later an app directory.|Could|Planned|A published connector can create and update tasks.|

### DETAILED SPECIFICATION: PUBLIC API, TOKENS AND WEBHOOKS

Everything people can do in the interface must be possible through a documented, versioned API.

**Tokens and scopes**

|**ITEM**|**SPECIFICATION**|
|---|---|
|Token kinds|Personal token (acts as one person with that person's permissions) and service token (created by an administrator, named, role-limited)|
|Scopes|read, write, admin; each limited to the whole workspace or chosen projects|
|Storage and display|Shown once at creation; only a hash is stored; last-used time and address recorded; revocable at once|
|Authentication|Authorization: Bearer header; the sign-in cookie is ignored on token calls, and token calls skip the same-origin check|
|Limits|600 requests per minute per token; 429 with Retry-After and rate-limit headers|
|Versioning|The application uses /api and may change at any time. The public API is /api/v1 and is stable: breaking changes only in a new version, deprecated endpoints announced 6 months ahead. Every action the application can do gets a /api/v1 equivalent; the two routes are separate sets.|
|Format|JSON; ISO dates; cursor pagination with next cursor; a request-key header on creates so a repeated request is not applied twice; consistent error body {code, message, field}|
|Documentation|OpenAPI 3 document served at /api/v1/openapi.json and a rendered reference|

#### Webhook events

|**EVENT**|**SENT WHEN**|
|---|---|
|task.created, task.updated, task.deleted|A task changes; updates list the changed fields with old and new values|
|comment.created, comment.updated, comment.deleted|A comment changes|
|sprint.started, sprint.completed|A sprint changes state|
|project.created, project.archived|A project changes|
|member.added, member.removed,|Membership changes|
|member.role_changed||

#### Webhook delivery

- Each endpoint has a secret; every delivery attempt carries a signature (HMAC-SHA256) and the time of that attempt, so the receiver can check who sent it and reject copies older than 5 minutes; a retry is signed afresh.

- Failed deliveries (non-2xx or timeout over 10 seconds) retry after 1 minute, 5 minutes, 30 minutes, 2 hours and 12 hours, then the endpoint is paused and its owner notified.

- A delivery log shows the last 100 attempts per endpoint with request, status and response time, and allows resend.

- Events are delivered at least once. Each event carries an id and a per-task sequence number, so receivers can ignore duplicates and ignore events older than one they have already seen. A failing delivery does not hold up later events for the same task.

#### Built-in integrations

- Chat: post to a channel when chosen events happen; create a task from a message; show a preview when a task link is pasted.

- Code hosting: link branches, commits and pull requests to a task by its key; move a task when a pull request merges.

- Calendar: a private subscription feed of a person's due dates, and optional two-way sync of scheduled tasks.

Email: create tasks by forwarding to a project address; reply to a notification to comment.
## 6.19 Security and administration

Security and compliance teams can approve Cortex Tracker without exceptions.

Prefix `FR-ADM` · 0 of 6 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-ADM-01`|Audit log: who did what, when and from where; filterable; export; retention policy.|Must|Planned|Security events (sign-in, role change, export) are never missing.|
|`FR-ADM-02`|Admin console: members, seats, storage, sessions and usage.|Should|Planned|An admin sees storage use per project.|
|`FR-ADM-03`|Domain verification, allowed email domains and enforced SSO.|Should|Planned|Outside domains cannot be invited when restricted.|
|`FR-ADM-04`|Data protection tooling: subject access requests, retention and legal hold, documented backup and restore.|Should|Planned|A subject access export completes within 24 hours.|
|`FR-ADM-05`|Data residency choice and customer-managed encryption keys.|Could|Planned|Region is selectable at workspace creation.|
|`FR-ADM-06`|Plans, seats, limits and billing if offered commercially.|Could|Planned|Limits are enforced without data loss.|

### DETAILED SPECIFICATION: SECURITY AND ADMINISTRATION

Controls that security and compliance teams require before approving the product.

**Audit events (all to build; the activity feed already records task, project and member changes)**

|**CATEGORY**|**EVENTS**|
|---|---|
|Sign-in|Sign-in success and failure, sign-out, password change, reset request and use, session revoked, two-factor enrolled or removed|
|Membership|Invitation sent, revoked, accepted; role changed; member removed; reset link created|
|Content|Project created, archived, restored, deleted; workspace renamed or deleted; task deleted in bulk; export performed; import performed|
|Security|Token created or revoked; webhook added; automation rule created; single sign-on settings changed; audit export downloaded|

#### Administration console

|**SETTING**|**SPECIFICATION**|
|---|---|
|Security policy|Require two-factor for all members; allowed email domains; session length; idle timeout; password rules (FR-AUT-15); allowed IP ranges. Each setting may tighten a default rule but not loosen it (BRL-26)|
|Single sign-on|SAML 2.0 and OpenID Connect; just-in-time account creation; role mapping from groups; enforce for a verified domain; a separate owner login that still works if single sign-on fails|
|Provisioning|SCIM 2.0 users and groups; deactivate removes access within 5 minutes and reassigns or keeps tasks as the administrator chooses|
|Data|Retention for deleted items, audit log retention (minimum 12 months), data export, workspace deletion as in BRL-24|
|Usage|Members, storage used against quota, API usage, last sign-in per member|
#### Audit log rules

Records actor, action, target, time, address and result; cannot be edited or deleted by any role.

Searchable by actor, action, target and date; export to CSV; visible to owners and administrators.

## 6.20 AI-assisted work (exploratory)

Reduce typing and triage effort, only where the customer has opted in.

Prefix `FR-AI` · 0 of 5 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-AI-01`|Summarise a task and its comment thread; draft a status update.|Could|Planned|Summary cites the comments it used.|
|`FR-AI-02`|Suggest subtasks from a description and acceptance criteria.|Could|Planned|User reviews before anything is created.|
|`FR-AI-03`|Natural-language search and filters ("overdue design tasks").|Could|Planned|The generated filter is shown and editable.|
|`FR-AI-04`|Duplicate detection and assignee or priority suggestions.|Could|Planned|Suggestions are never applied automatically.|
|`FR-AI-05`|Governance: opt-in per workspace, administrator controls, audit of AI actions, customer data never used to train models.|Must|Planned|Any AI feature is off until an admin enables it.|

### DETAILED SPECIFICATION: AI-ASSISTED WORK (OPT-IN)

Assistance reduces typing and triage; it is off until an administrator enables it.

**Features and controls**

|**FEATURE**|**BEHAVIOUR**|
|---|---|
|Summaries|Summarise a long comment thread or a project's last week of activity|
|Drafting|Draft a task description or acceptance criteria from a title; the person edits before saving|
|Triage|Suggest labels, priority and assignee for a new task; suggestions are never applied without a click|
|Search|Natural-language questions answered from content the asker can already see|
|Controls|Workspace switch; per-feature switches; content is never used to train models; every request is recorded in the audit log without storing the content; permissions are respected so a person never receives text they could not open|

## 6.21 Mobile experience

Daily work must be possible from a phone. These requirements add to the responsive layout that is already built. Prefix `FR-MOB` · 0 of 5 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-MOB-01`|The web app is installable (manifest, icons, offline shell) and every main screen works at 360 px width.|Should|Partial|Install prompt works on current Chrome and Safari; no screen needs sideways scrolling at 360 px i|
|||||(verified today for the main screens).|
|`FR-MOB-02`|My Tasks, Inbox, task panel, comments and quick add work with touch targets of at least 44 px.|Should|Planned|Each action can be done one-handed with no target smaller than 44 px.|
|`FR-MOB-03`|Push notifications for assignments, mentions and due reminders, with a setting per type.|Should|Planned|A push arrives within 1 minute of the event and can be switched off per type.|
|`FR-MOB-04`|Read access to recently viewed projects offline, with comments and status changes queued and synced when back online.|Could|Planned|Changes made offline appear on the server once, in order, after reconnecting.|
|`FR-MOB-05`|A native application is decided after the installable app has been tested with users.|Could|Planned|A written decision exists with test results.|

## 6.22 Brand and platform housekeeping

Make the product consistent with its new name.

Prefix `FR-BRN` · 1 of 2 built

|**ID**|**REQUIREMENT**|**PRIORITY**|**STATUS**|**ACCEPTANCE CRITERIA**|
|---|---|---|---|---|
|`FR-BRN-01`|The product is named Cortex Tracker in the interface, emails, page titles, package and documents. Deployment identifiers (service and database names) keep their original names so an existing hosted deployment is not recreated; browser storage keys and the session cookie use the new name, so people sign in once more after the change.|Must|Built|No screen, email or page title uses the old working name; only imported data and customer-chosen workspace names may.|
|`FR-BRN-02`|Trademark and domain check for "Cortex Tracker" before public launch.|Must|Planned|Legal clearance recorded.|
# 7 Business rules and behaviour

These rules apply across modules. Where a module requirement and a rule seem to differ, the rule wins and the requirement must be corrected.

## 7.1 Business rules and limits

|**ID**|**RULE**|**ENFORCED**|
|---|---|---|
|`BRL-01`|Passwords are at least 12 characters, are not on a list of common passwords, are not a repeated character or a simple sequence, and do not contain the person's email name. Sign-in failures for an email and address are limited to 10 per 15 minutes; registration to 20 per hour per address; password-reset requests to 5 per hour per email and address; reset submissions to 15 per hour per address. Exceeding a limit returns 429.|Server|
|`BRL-02`|A session lasts 30 days and renews when more than half its life has passed. Only a hash of the session token is stored.|Server|
|`BRL-03`|An invitation is bound to one email address, is single use and expires after 14 days. A reset link by email expires after 1 hour; an administrator-created link after 24 hours; both are single use. Using a reset ends every other session of that person.|Server|
|`BRL-04`|Names: workspace, project and sprint names 1 to 80 characters; status, label and custom-field names 1 to 40; saved-view names 1 to 60; link names 1 to 120.|Server and form|
|`BRL-05`|A project key is 2 to 8 characters, stored in capitals, unique in the workspace. Task numbers are KEY-n, increase by one for each new task in the project, and are never reused.|Database|
|`BRL-06`|A task title is 1 to 300 characters. Descriptions are text. Estimates are whole minutes from 0 to 100,000. Story points are whole numbers from 0 to 1,000. Comments are 1 to 10,000 characters with at most 20 mentions.|Server|
|`BRL-07`|A start date cannot be after the due date. A due time requires a due date. An assignee must be a member of the workspace. Dates are calendar dates without time zones. A due time is a clock time with no zone, read in the workspace time zone (FR-WSP-11); system timestamps such as created and completed are stored in UTC.|Server|
|`BRL-08`|A project always has at least one status in the To do or In progress categories and one in the Done category. Deleting a status that tasks use requires choosing a replacement.|Server|
|`BRL-09`|Label names are unique per project and status names unique per project, ignoring case. Custom-field names are unique per project, ignoring case; a choice field has at least one choice.|Server|
|`BRL-10`|A blocking relation that would create a cycle of any length is refused. A task cannot relate to itself.|Server|
|`BRL-11`|Only one sprint per project can be active. A sprint can only receive tasks while planned or active. Completing a sprint requires a destination for unfinished tasks and freezes a snapshot; completed sprints cannot be edited.|Server|
|`BRL-12`|Archived projects are read-only: every create, update and delete inside them is refused with an "archived" error.|Server|
|`BRL-13`|A workspace always keeps at least one owner. Demoting or removing the last owner is refused. Deleting a workspace or project requires typing its exact name.|Server|
|`BRL-14`|Members can delete only tasks they created; administrators can delete any task or comment. Authors can edit and delete their own comments. Today a deleted task is gone for good; when trash is built (FR-TSK-15) the task and everything under it are hidden together and purged after 30 days.|Server|
|`BRL-15`|Attachments are at most 10 MB each, at most 25 per task, and count against a workspace quota (default 500 MB, set by ATTACHMENT_LIMIT_MB). Only PNG, JPEG, GIF, WebP and PDF may display inline; every other type downloads. Files are served with nosniff and a sandboxing content-security policy.|Server|
|`BRL-16`|Rendered text never interprets HTML. Only http, https and mailto links are active.|Client|
|`BRL-17`|Requests that rely on the sign-in cookie (the application) must come from the same origin and must send JSON, except file upload; a body larger than 256 KB is refused except for file upload. Requests that carry an API token in an Authorization header are not subject to the origin check, and the cookie is ignored on them.|Server|
|`BRL-18`|An unknown or forbidden resource returns the same 404, so identifiers cannot be probed. A known resource with too little permission returns 403 with a plain-language message.|Server|
|`BRL-19`|Editing the same title or description concurrently is detected using the value present when editing began; the editor chooses to keep the other person's version or overwrite it. Different fields never conflict.|Server and client|
|`BRL-20`|Completing a recurring task creates the next copy exactly once with the same details and a date moved forward by the rule. A month-end date is clamped to the last day of a shorter month.|Server|
|`BRL-21`|Bulk actions apply to all selected tasks or none. Members cannot bulk-delete tasks they did not create.|Server|
|`BRL-23`|Every endpoint except sign-in, first-account sign-up, invitation lookup and password reset checks that the caller belongs to the workspace that owns the resource. "Signed in" alone never grants access to workspace data. Only an Admin or Owner of an existing workspace may create a new workspace.|Server|
|`BRL-24`|A workspace is never deleted automatically. It is deleted only when an Admin or Owner chooses Delete and types its name; then access ends at once, an Owner can restore it for 14 days, and then it is purged. Personal data is removed within 30 days of the purge request and backups age out within 35 days. (Today deletion is immediate and permanent.)|Server|
|`BRL-25`|Planned limits: API 600 requests per minute per token; import files up to 20 MB and 50,000 rows; time entries 1 to 1,440 minutes; trash kept 30 days; 25 dashboards per workspace; 50 automation rules per project; docs nested 5 levels; 1 to 10 results per goal; subtasks nested 5 levels. These are the same kind of rule as the ones above.|Server|
|`BRL-26`|Every number in this table is a default. A workspace security policy may tighten a limit (for example a longer minimum password or a shorter session) but never loosen it below the default.|Server|
|`BRL-22`|Lists larger than 500 rows are returned in cursor pages ordered by a stable key; the client renders 100 rows at a time.|Server and client|

## 7.2 State machines

### TASK

A task's state is its status; statuses belong to a category (To do, In progress, Done) that reports use.

|**FROM**|**EVENT**|**TO**|**RULE**|
|---|---|---|---|
|(new)|Create|First To do status, or the chosen status|Reporter and creation time recorded; reporter and assignee start watching|
|Any status|Change status|Any other status of the|Moving to Done records the completion time;|
|||project|moving out of Done clears it; recurrence runs i|
||||on first completion|
|Done|Reopen|To do or In progress|Blocked badge recalculated for dependants|
|Any|Delete|(removed)|Today: permanent; subtasks, comments, files and relations go with it; members only for tasks they created|
|Any|Planned: move to trash|Trashed|Hidden with everything under it; restorable by an Admin or the person who deleted it|
|Trashed|Restore, or 30 days pass|Previous status, or purged|Restore brings back subtasks, comments, files and relations|

### SPRINT

One active sprint per project.

|**FROM**|**EVENT**|**TO**|**RULE**|
|---|---|---|---|
|(new)|Create|Planned|Name required; end not before start|
|Planned|Start|Active|Refused if another sprint is active; missing dates default to a two-week sprint from today|
|Active|Complete|Completed|Unfinished tasks move to the backlog or a planned sprint; a snapshot of tasks and points is stored; becomes read-only|
|Planned|Delete|(removed)|Its tasks return to the backlog|

### INVITATION

Single use and bound to an email address.

|**FROM**|**EVENT**|**TO**|**RULE**|
|---|---|---|---|
|(new)|Create|Pending|Role chosen; link shown once; email sent if i|
||||configured|
|Pending|Accept|Accepted|Creates or links the account and membership;|
||||may claim a placeholder member|
|Pending|Revoke|Revoked|Link stops working|
|Pending|14 days pass|Expired|Link stops working|

### PASSWORD RESET

Single use.

|**FROM**|**EVENT**|**TO**|**RULE**|
|---|---|---|---|
|(new)|Request by email, or created by an administrator|Pending|Email request answers identically for known and unknown addresses|
|Pending|Submit new password|Used|Every other session of the person ends|
|Pending|1 hour (email) or 24 hours (administrator)|Expired|Link stops working|

### NOTIFICATION

Created by events; shown in the app at once and emailed in batches.
|**FROM**|**EVENT**|**TO**|**RULE**|
|---|---|---|---|
|(new)|Event occurs|Unread|Not created for the person who caused the event|
|Unread|Open or mark read|Read|Unread badge updates|
|Unread|2 minutes pass and email is|Emailed|Grouped into one digest per person; never sent|
||on||twice|

### PLANNED: AUTOMATION RUN

Specified in section 6.

|**FROM**|**EVENT**|**TO**|**RULE**|
|---|---|---|---|
|(new)|Trigger fires and conditions|Queued|A unique key per event stops the same event|
||pass||running twice|
|Queued|Worker picks up|Running|Actions execute in order|
|Running|All actions succeed|Succeeded|Logged|
|Running|An action fails|Failed|Retried up to 3 times with delay, then flagged to the rule owner|

## 7.3 Notification rules

No one is notified of their own action. In-app notifications are immediate; email is batched into one digest per person after two minutes and skipped when the person has switched email off.

|**EVENT**|**RECIPIENTS**|**IN APP**|**EMAIL**|
|---|---|---|---|
|Task assigned to you|The new assignee|Yes|Digest|
|You are mentioned in a comment or description|Each mentioned person (who then also watches)|Yes|Digest|
|Comment added to a task you watch|All watchers except the author|Yes|Digest|
|Status of a task you watch changes|All watchers except the person who changed it|Yes|Digest|
|Task becomes due today or overdue|Assignee|Inbox reminder, worked out when the Inbox is opened (no stored notification)|No; email reminders need FR-NTF-07|
|Invitation accepted|The person who sent it|Yes|Digest|
|You are invited to a workspace you can already see|The invited person with an account|Yes|Digest|
|Invitation sent|The invited address|No|Immediate email|
|Password reset requested|The account email, if the account exists|No|Immediate email|
|Planned: automation failed|Rule owner|Yes|Digest|
|Planned: report ready or scheduled report|Subscribers|Yes|Email with link|
|Planned: goal or time-sheet|Owner|Yes|Digest|
|deadline||||

#### Notification types

|**TYPE**|**MEANING**|**STATE**|
|---|---|---|
|assigned|You were given a task|Built|
|mentioned|You were mentioned|Built|
|comment|A comment on a task you watch|Built|
|status|A status change on a task you watch|Built|
|invite|An invitation was sent to you, or the person you invited accepted|Built|
|due|A task became due or overdue (email and push)|Planned|
|automation_failed|An automation rule failed|Planned|
|report|A scheduled report is ready|Planned|

Adding a type needs a migration that extends the allowed values of the type column.

## 7.4 Interface conventions

- Every request is authenticated and authorised against the caller's workspace role; unknown and forbidden resources look identical (404).

- All writes validate input against an allow-list; unknown fields are rejected so mistakes never pass silently.

- Lists are cursor-paginated with stable ordering; large responses are compressed.

- Every change bumps a workspace revision so clients refresh only when something changed.

- Dates are plain calendar dates (no hidden time zones); times are stored as UTC timestamps.

- Destructive operations require explicit confirmation and are recorded in history.
# 8 Non-functional requirements

Targets are the commitments; the third column records what is actually evidenced today, so nothing is claimed that has not been measured.

|**AREA**|**REQUIREMENT**|**EVIDENCE TODAY**|**STATE**|
|---|---|---|---|
|**Performance**|Interactive actions respond in under 300 ms at p95; opening a project of 10,000 tasks is usable in under 1 second; search under 200 ms at 20,000 tasks.|Measured on one instance with a local database: first page of 500 tasks about 28 ms; 2,000-task page about 114 ms; whole 20,000- task project in about 1 s; search about 78 ms; browser usable after about 0.3 s for 10,000 tasks. Not yet measured under production load.|Partly verified|
|**Scalability**|Support 200 concurrent users and 1,000 members per workspace on a single instance; scale out with a shared session and rate-limit store.|Not yet load-tested. Today the sign-in rate limiter and live-update polling are per process.|Target, to validate|
|**Availability** **and recovery**|99.5% monthly availability; daily backups with point-in-time recovery; recovery time under 4 hours.|Health endpoint present; backups depend on the hosting database plan.|Target|
|**Security**|Meet OWASP ASVS 4.0.3 level 2; TLS everywhere; secrets in environment variables; dependency scanning; independent penetration test before general availability.|Strong sign-in, origin checks, rate limits, role checks on every request, safe markdown and file serving, strict content-security policy are in place. Dependency scanning and penetration test pending.|Partly verified|
|**Privacy and** **compliance**|Data protection laws (for example GDPR and Nigeria's NDPA) supported through export, deletion, retention and a data-processing agreement.|Export and deletion tooling planned (FR-IMP- 05, FR-ADM-04).|Planned|
|**Accessibility**|WCAG 2.1 level AA; all functions available by keyboard.|Automated scan of every main screen in light and dark themes with zero serious or critical findings; keyboard alternatives for drag and drop. Manual screen-reader audit pending.|Partly verified|
|**Browser and** **device** **support**|Latest two versions of Chrome, Edge, Firefox and Safari; responsive from 360 px wide.|Verified on Chromium (desktop and phone width). Other browsers not yet tested.|Partly verified|
|**Localisation**|English first; language, date, time-zone and right-to-left support designed in.|Dates use the browser locale; strings are not yet externalised.|Planned|
|**Data integrity**|Transactional writes, referential integrity, versioned migrations, conflict detection on shared text.|In place; 77 automated API tests exercise permissions, limits and cascade behaviour.|Verified|
|**Observability**|Structured logs, error tracking, metrics and alerting; request tracing.|Basic logs and health check only.|Planned|
|**Maintainabilit** **y**|Automated tests and CI on every change; documentation for setup and operations.|Test suites and CI workflow committed; README documents setup, email, environment and security.|Verified|
|**Usability**|A new user creates and completes a task within 5 minutes without training.|Not yet measured with users.|Target, to validate|
# 9 Architecture, data and API

## 9.1 System context

Solid boxes exist today; dashed boxes are planned.

```mermaid
flowchart LR
  Browser["Browser (built)<br/>React single-page app; list, board, backlog, timeline, calendar, daily; task panel, palette; polls for changes every 5 s"]
  Server["Cortex Tracker server (built)<br/>Node.js 22 + Express; auth, workspaces, projects, tasks, collaboration, files, sprints, custom fields; email worker; static assets"]
  DB[("PostgreSQL 16 (built)<br/>users, workspaces, members, projects, tasks, sprints, comments, activity, files, notifications, saved views; versioned migrations")]
  SMTP["SMTP provider (built)<br/>invites, resets, digests"]
  Browser -->|"HTTPS + JSON"| Server
  Server -->|JSON| Browser
  Server -->|SQL| DB
  DB -->|rows| Server
  Server --> SMTP
  WS["WebSocket gateway (planned)<br/>instant updates"]
  JQ["Job queue and workers (planned)<br/>automations, webhooks"]
  OS["Object storage (planned)<br/>large files, virus scanning"]
  API["Public API and webhooks (planned)<br/>tokens, scopes"]
  IDP["Identity providers (planned)<br/>single sign-on: SAML, OpenID Connect"]
  INTG["Integrations (planned)<br/>chat, code and calendar tools"]
  Server -.-> WS
  Server -.-> JQ
  Server -.-> OS
  Server -.-> API
  Server -.-> IDP
  Server -.-> INTG
```

Solid boxes exist today; dashed arrows lead to planned components. The original figure draws the planned boxes without connecting lines; the dashed arrows here only group them with the server.

## 9.2 Technology

|**LAYER**|**CHOICE**|
|---|---|
|**Frontend**|React 19 single-page app, Vite, Tailwind CSS; no UI framework dependency; small custom router and state layer.|
|**Backend**|Node.js 22 and Express; JSON API under /api; cookie sessions; background email worker.|
|**Database**|PostgreSQL 16; versioned SQL migrations; relational model with constraints; files are stored in the database today.|
|**Security**|scrypt password hashing; hashed session and invite tokens; origin check; rate limiting; strict content-security policy.|
|**Email**|Optional SMTP through nodemailer; templates with text and HTML; batched digests.|
|**Quality**|node:test API suite on real PostgreSQL; Playwright browser suite with axe accessibility scans; GitHub Actions CI; load benchmark script.|
|**Hosting**|Single web service plus managed PostgreSQL (Render blueprint included); also runs on any host with Node and PostgreSQL.|
## 9.3 Data model

Main entities and how they relate.

```mermaid
flowchart TD
  W["Workspace<br/>isolation boundary"] --> M["Member<br/>one role per user"]
  W --> P["Project<br/>key, archive state"]
  W --> I["Invite<br/>single use, 14 days"]
  M --> U["User<br/>sessions, resets"]
  P --> T["Task<br/>KEY-n, subtasks, sprint"]
  P --> CFG["Status, Label, Field, Sprint<br/>configured per project"]
  T --> C["Comment, Activity<br/>discussion, history"]
  T --> A["Attachment, Link<br/>files, references"]
  T --> R["Relation<br/>blocks, relates, duplicates"]
  T --> LV["Label, Field value<br/>tags, custom data"]
  T --> WN["Watcher, Notification<br/>alerts"]
```

Saved views belong to a project and a user. Every record belongs to exactly one workspace.

**Entities:** User · Session · Workspace · Member (role) · Invite · Password reset · Project · Status · Label · Custom field · Sprint · Task · Task label · Field value · Legacy import · Relation · Comment · Link · Attachment · Watcher · Activity · Notification · Saved view.

## 9.4 Data dictionary

Generated from the database migrations, so it matches the product exactly: 23 tables. Types are PostgreSQL types; "→" marks a foreign key and its delete behaviour.

### `users`

| Column | Type | Constraints |
|---|---|---|
| `id` | uuid | PRIMARY KEY |
| `email` | text |  |
| `name` | text | NOT NULL |
| `password_hash` | text |  |
| `color` | text | NOT NULL DEFAULT '#4a7a0a' |
| `theme` | text | NOT NULL DEFAULT 'system' CHECK (theme IN ('system','light','dark')) |
| `is_placeholder` | boolean | NOT NULL DEFAULT false |
| `created_at` | timestamptz | NOT NULL default now |
| `last_login_at` | timestamptz |  |
| `email_notifications` | boolean | NOT NULL DEFAULT true |

### `sessions`

| Column | Type | Constraints |
|---|---|---|
| `id` | uuid | PRIMARY KEY |
| `user_id` | uuid | NOT NULL → users (cascade) |
| `token_hash` | text | NOT NULL UNIQUE |
| `user_agent` | text |  |
| `created_at` | timestamptz | NOT NULL default now |
| `expires_at` | timestamptz | NOT NULL |

### `workspaces`

| Column | Type | Constraints |
|---|---|---|
| `id` | uuid | PRIMARY KEY |
| `name` | text | NOT NULL |
| `slug` | text | NOT NULL UNIQUE |
| `created_by` | uuid | → users (set null) |
| `created_at` | timestamptz | NOT NULL default now |
| `rev` | bigint | NOT NULL DEFAULT 1 |

### `members`

| Column | Type | Constraints |
|---|---|---|
| `workspace_id` | uuid | NOT NULL → workspaces (cascade) |
| `user_id` | uuid | NOT NULL → users (cascade) |
| `role` | text | NOT NULL CHECK (role IN ('owner','admin','member','viewer')) |
| `joined_at` | timestamptz | NOT NULL default now |

### `invites`

| Column | Type | Constraints |
|---|---|---|
| `id` | uuid | PRIMARY KEY |
| `workspace_id` | uuid | NOT NULL → workspaces (cascade) |
| `email` | text | NOT NULL |
| `role` | text | NOT NULL CHECK (role IN ('admin','member','viewer')) |
| `token_hash` | text | NOT NULL UNIQUE |
| `placeholder_user_id` | uuid | → users (set null) |
| `invited_by` | uuid | → users (set null) |
| `created_at` | timestamptz | NOT NULL default now |
| `expires_at` | timestamptz | NOT NULL |
| `accepted_at` | timestamptz |  |

### `projects`

| Column | Type | Constraints |
|---|---|---|
| `id` | uuid | PRIMARY KEY |
| `workspace_id` | uuid | NOT NULL → workspaces (cascade) |
| `key` | text | NOT NULL CHECK (key ~ '^[A-Z][A-Z0-9]{1,7}$') |
| `name` | text | NOT NULL |
| `description` | text | NOT NULL DEFAULT '' |
| `color` | text | NOT NULL DEFAULT '#4a7a0a' |
| `lead_id` | uuid | → users (set null) |
| `archived` | boolean | NOT NULL DEFAULT false |
| `task_seq` | integer | NOT NULL DEFAULT 0 |
| `created_by` | uuid | → users (set null) |
| `created_at` | timestamptz | NOT NULL default now |

### `statuses`

| Column | Type | Constraints |
|---|---|---|
| `id` | uuid | PRIMARY KEY |
| `project_id` | uuid | NOT NULL → projects (cascade) |
| `name` | text | NOT NULL |
| `category` | text | NOT NULL CHECK (category IN ('todo','active','done')) |
| `color` | text | NOT NULL DEFAULT '#94a3b8' |
| `position` | integer | NOT NULL DEFAULT 0 |

### `labels`

| Column | Type | Constraints |
|---|---|---|
| `id` | uuid | PRIMARY KEY |
| `project_id` | uuid | NOT NULL → projects (cascade) |
| `name` | text | NOT NULL |
| `color` | text | NOT NULL DEFAULT '#64748b' |

### `tasks`

| Column | Type | Constraints |
|---|---|---|
| `id` | uuid | PRIMARY KEY |
| `project_id` | uuid | NOT NULL → projects (cascade) |
| `number` | integer | NOT NULL |
| `title` | text | NOT NULL |
| `description` | text | NOT NULL DEFAULT '' |
| `status_id` | uuid | NOT NULL → statuses |
| `priority` | text | NOT NULL DEFAULT 'medium' CHECK (priority IN ('urgent','high','medium','low','none')) |
| `assignee_id` | uuid | → users (set null) |
| `reporter_id` | uuid | → users (set null) |
| `parent_id` | uuid | → tasks (cascade) |
| `start_date` | date |  |
| `due_date` | date |  |
| `due_time` | time |  |
| `estimate_minutes` | integer | CHECK (estimate_minutes IS NULL OR estimate_minutes >= 0) |
| `position` | double precision | NOT NULL DEFAULT 0 |
| `created_at` | timestamptz | NOT NULL default now |
| `updated_at` | timestamptz | NOT NULL default now |
| `completed_at` | timestamptz |  |
| `sprint_id` | uuid | → sprints (set null) |
| `points` | integer | CHECK (points IS NULL OR (points >= 0 AND points <= 1000)) |
| `recurrence` | jsonb |  |
| `recurrence_spawned` | boolean | NOT NULL DEFAULT false |

### `task_labels`

| Column | Type | Constraints |
|---|---|---|
| `task_id` | uuid | NOT NULL → tasks (cascade) |
| `label_id` | uuid | NOT NULL → labels (cascade) |

### `task_watchers`

| Column | Type | Constraints |
|---|---|---|
| `task_id` | uuid | NOT NULL → tasks (cascade) |
| `user_id` | uuid | NOT NULL → users (cascade) |

### `comments`

| Column | Type | Constraints |
|---|---|---|
| `id` | uuid | PRIMARY KEY |
| `task_id` | uuid | NOT NULL → tasks (cascade) |
| `author_id` | uuid | → users (set null) |
| `body` | text | NOT NULL |
| `created_at` | timestamptz | NOT NULL default now |
| `edited_at` | timestamptz |  |

### `links`

| Column | Type | Constraints |
|---|---|---|
| `id` | uuid | PRIMARY KEY |
| `task_id` | uuid | NOT NULL → tasks (cascade) |
| `name` | text | NOT NULL |
| `url` | text | NOT NULL |
| `created_by` | uuid | → users (set null) |
| `created_at` | timestamptz | NOT NULL default now |

### `activity`

| Column | Type | Constraints |
|---|---|---|
| `id` | bigserial | PRIMARY KEY |
| `workspace_id` | uuid | NOT NULL → workspaces (cascade) |
| `project_id` | uuid | → projects (cascade) |
| `task_id` | uuid | → tasks (cascade) |
| `actor_id` | uuid | → users (set null) |
| `action` | text | NOT NULL |
| `detail` | jsonb | NOT NULL DEFAULT '{}'::jsonb |
| `created_at` | timestamptz | NOT NULL default now |

### `notifications`

| Column | Type | Constraints |
|---|---|---|
| `id` | bigserial | PRIMARY KEY |
| `user_id` | uuid | NOT NULL → users (cascade) |
| `workspace_id` | uuid | NOT NULL → workspaces (cascade) |
| `task_id` | uuid | → tasks (cascade) |
| `actor_id` | uuid | → users (set null) |
| `type` | text | NOT NULL CHECK (type IN ('assigned','mentioned','comment','status','invite')) |
| `body` | text | NOT NULL DEFAULT '' |
| `read_at` | timestamptz |  |
| `created_at` | timestamptz | NOT NULL default now |
| `emailed_at` | timestamptz |  |

### `saved_views`

| Column | Type | Constraints |
|---|---|---|
| `id` | uuid | PRIMARY KEY |
| `workspace_id` | uuid | NOT NULL → workspaces (cascade) |
| `project_id` | uuid | NOT NULL → projects (cascade) |
| `user_id` | uuid | NOT NULL → users (cascade) |
| `name` | text | NOT NULL |
| `view` | text | NOT NULL CHECK (view IN ('list','board','backlog','timeline','calendar','daily')) |
| `config` | jsonb | NOT NULL DEFAULT '{}'::jsonb |
| `shared` | boolean | NOT NULL DEFAULT false |
| `created_at` | timestamptz | NOT NULL default now |

### `legacy_import`

| Column | Type | Constraints |
|---|---|---|
| `done_at` | timestamptz | NOT NULL default now |
| `tasks` | integer | NOT NULL DEFAULT 0 |

### `password_resets`

| Column | Type | Constraints |
|---|---|---|
| `id` | uuid | PRIMARY KEY |
| `user_id` | uuid | NOT NULL → users (cascade) |
| `token_hash` | text | NOT NULL UNIQUE |
| `created_by` | uuid | → users (set null) |
| `created_at` | timestamptz | NOT NULL default now |
| `expires_at` | timestamptz | NOT NULL |
| `used_at` | timestamptz |  |

### `attachments`

| Column | Type | Constraints |
|---|---|---|
| `id` | uuid | PRIMARY KEY |
| `task_id` | uuid | NOT NULL → tasks (cascade) |
| `filename` | text | NOT NULL |
| `mime` | text | NOT NULL |
| `size` | integer | NOT NULL CHECK (size > 0) |
| `data` | bytea | NOT NULL |
| `created_by` | uuid | → users (set null) |
| `created_at` | timestamptz | NOT NULL default now |

### `task_relations`

| Column | Type | Constraints |
|---|---|---|
| `id` | uuid | PRIMARY KEY |
| `from_task` | uuid | NOT NULL → tasks (cascade) |
| `to_task` | uuid | NOT NULL → tasks (cascade) |
| `type` | text | NOT NULL CHECK (type IN ('blocks','relates','duplicates')) |
| `created_by` | uuid | → users (set null) |
| `created_at` | timestamptz | NOT NULL default now |

### `sprints`

| Column | Type | Constraints |
|---|---|---|
| `id` | uuid | PRIMARY KEY |
| `project_id` | uuid | NOT NULL → projects (cascade) |
| `name` | text | NOT NULL |
| `goal` | text | NOT NULL DEFAULT '' |
| `start_date` | date |  |
| `end_date` | date |  |
| `state` | text | NOT NULL DEFAULT 'planned' CHECK (state IN ('planned','active','completed')) |
| `summary` | jsonb |  |
| `created_at` | timestamptz | NOT NULL default now |
| `completed_at` | timestamptz |  |

### `custom_fields`

| Column | Type | Constraints |
|---|---|---|
| `id` | uuid | PRIMARY KEY |
| `project_id` | uuid | NOT NULL → projects (cascade) |
| `name` | text | NOT NULL |
| `type` | text | NOT NULL CHECK (type IN ('text','number','date','select','checkbox')) |
| `options` | jsonb | NOT NULL DEFAULT '[]'::jsonb |
| `position` | integer | NOT NULL DEFAULT 0 |
| `created_at` | timestamptz | NOT NULL default now |

### `task_field_values`

| Column | Type | Constraints |
|---|---|---|
| `task_id` | uuid | NOT NULL → tasks (cascade) |
| `field_id` | uuid | NOT NULL → custom_fields (cascade) |
| `value` | jsonb | NOT NULL |

## 9.5 Tables to add

Needed by the modules not yet built. Names and columns are the starting design; keep migrations forward-only.

|**TABLE**|**PURPOSE**|**KEY COLUMNS**|
|---|---|---|
|`audit_log`|Immutable administrative and security events|id, workspace_id, actor_id, action, target_type, target_id, detail (jsonb, like activity), ip, created_at; append-only, no update or delete rights|
|`api_tokens`|Personal and service tokens|id, workspace_id, user_id, name, token_hash, scopes (list), project_ids (list, empty = whole workspace), last_used_at, expires_at, revoked_at|
|`webhook_endpoints` and `webhook_deliveries`|Outbound events and their log|url, secret_hash, events, active, paused_at; delivery: endpoint_id, event_id, status, attempt, response_ms, created_at|
|`automation_rules` and `automation_runs`|Rules and run log|rule: project_id, name, trigger, conditions, actions, enabled, created_by; run: rule_id, task_id, outcome, detail, started_at|
|`task_assignees`|Multiple assignees|task_id, user_id; filled from tasks.assignee_id by migration; the old column stays read-only for one version, then is removed|
|`task_types and workflows`|Types and allowed transitions|type: project_id, name, icon, fields; transition: project_id, from_status_id, to_status_id, required_fields|
|`time_entries` and `timesheets`|Time tracking|task_id, user_id, started_at, minutes, note, billable; timesheet: user_id, week, state, approved_by|
|`docs and doc_versions`|Pages and history|doc: parent_id, title, body, owner_id; version: doc_id, body, created_by, created_at|
|`goals and goal_results`|Objectives and measurable results|goal: title, owner_id, period; result: goal_id, kind, target, current, linked task filter|
|`forms` and `form_submissions`|Intake|form: project_id, fields, default status, public flag; submission: form_id, answers, task_id|
|`dashboards and widgets`|Custom reporting|dashboard: workspace_id, name, shared; widget: dashboard_id, kind, filter, position|
|`tasks (added columns)`|Trash with restore|deleted_at and deleted_by columns on tasks, with a 30-day purge job; comments, files and relations are hidden by their task|
|`workspaces` (added columns)|Time zone and deletion|timezone (IANA name, default Africa/Lagos), deleted_at, purge_after|
|`project_members` and `guest_access`|Private projects and guests|project_id, user_id, role; guest flag on members|
|`two_factor` and `recovery_codes`|Two-factor sign-in|user_id, secret (encrypted), enrolled_at; hashed recovery codes|
|`sso_connections` and `scim_tokens`|Identity providers|workspace_id, protocol, metadata, domain, role_map|
|`notification_preferences`|Per-type delivery settings|user_id, event_type, in_app, email, push|

## 9.6 API reference

The 75 endpoints in the current product, read from the code. "Who can call it" gives the lowest workspace role (Viewer+ means any member), with the exceptions in words; write endpoints also require a same-origin JSON request. Unknown or forbidden resources return 404.

### ACCOUNTS AND INVITATIONS

|**METHOD**|**PATH**|**WHO CAN CALL IT**|
|---|---|---|
|`GET`|`/api/auth/status`|Anyone|
|`GET`|`/api/invites/:token`|Anyone with the link|
|`POST`|`/api/auth/register`|Anyone (first account, or with an invitation)|
|`POST`|`/api/auth/login`|Anyone|
|`POST`|`/api/auth/logout`|Signed in|
|`GET`|`/api/auth/me`|Signed in|
|`PATCH`|`/api/auth/me`|Signed in|
|`POST`|`/api/auth/password`|Signed in|
|`POST`|`/api/auth/forgot`|Anyone|
|`GET`|`/api/auth/reset/:token`|Anyone with the link|
|`POST`|`/api/auth/reset`|Anyone with the link|
|`POST`|`/api/invites/:token/accept`|Signed in, as the invited address|
### WORKSPACES, MEMBERS AND INVITATIONS

|**METHOD**|**PATH**|**WHO CAN CALL IT**|
|---|---|---|
|`POST`|`/api/workspaces`|Admin+ in any workspace (becomes Owner of the new one)|
|`GET`|`/api/workspaces/:wid`|Viewer+|
|`PATCH`|`/api/workspaces/:wid`|Admin+|
|`DELETE`|`/api/workspaces/:wid`|Admin+ (name typed to confirm)|
|`GET`|`/api/workspaces/:wid/rev`|Viewer+|
|`GET`|`/api/workspaces/:wid/members`|Viewer+ (emails shown to Admin+ only)|
|`PATCH`|`/api/workspaces/:wid/members/:uid`|Admin+|
|`DELETE`|`/api/workspaces/:wid/members/:uid`|Admin+ for others (only Owner removes an Owner); anyone for themselves|
|`POST`|`/api/workspaces/:wid/members/:uid/reset-link`|Admin+|
|`GET`|`/api/workspaces/:wid/invites`|Admin+|
|`POST`|`/api/workspaces/:wid/invites`|Admin+|
|`DELETE`|`/api/workspaces/:wid/invites/:id`|Admin+|
|`GET`|`/api/workspaces/:wid/activity`|Viewer+|
|`GET`|`/api/workspaces/:wid/overview`|Viewer+|
|`GET`|`/api/workspaces/:wid/search`|Viewer+|

### PROJECTS, STATUSES AND LABELS

|**METHOD**|**PATH**|**WHO CAN CALL IT**|
|---|---|---|
|`GET`|`/api/workspaces/:wid/projects`|Viewer+|
|`POST`|`/api/workspaces/:wid/projects`|Member+|
|`GET`|`/api/projects/:pid`|Viewer+|
|`PATCH`|`/api/projects/:pid`|Admin+|
|`DELETE`|`/api/projects/:pid`|Admin+|
|`POST`|`/api/projects/:pid/statuses`|Admin+|
|`POST`|`/api/projects/:pid/statuses/reorder`|Admin+|
|`PATCH`|`/api/statuses/:sid`|Admin+|
|`DELETE`|`/api/statuses/:sid`|Admin+|
|`POST`|`/api/projects/:pid/labels`|Member+|
|`PATCH`|`/api/labels/:lid`|Admin+|
|`DELETE`|`/api/labels/:lid`|Admin+|

### TASKS

|**METHOD**|**PATH**|**WHO CAN CALL IT**|
|---|---|---|
|`GET`|`/api/projects/:pid/tasks`|Viewer+|
|`GET`|`/api/projects/:pid/relations`|Viewer+|
|`POST`|`/api/projects/:pid/tasks`|Member+|
|`GET`|`/api/tasks/:tid`|Viewer+|
|`PATCH`|`/api/tasks/:tid`|Member+|
|`DELETE`|`/api/tasks/:tid`|Member+ for own tasks; Admin+ for any|
|`POST`|`/api/projects/:pid/tasks/bulk`|Member+ (Member+ deletes only own tasks; Admin+ any)|
|`GET`|`/api/workspaces/:wid/my-tasks`|Viewer+|
### SPRINTS AND CUSTOM FIELDS

|**METHOD**|**PATH**|**WHO CAN CALL IT**|
|---|---|---|
|`GET`|`/api/projects/:pid/sprints`|Viewer+|
|`POST`|`/api/projects/:pid/sprints`|Member+|
|`PATCH`|`/api/sprints/:sid`|Member+|
|`POST`|`/api/sprints/:sid/start`|Member+|
|`POST`|`/api/sprints/:sid/complete`|Member+|
|`DELETE`|`/api/sprints/:sid`|Member+|
|`GET`|`/api/sprints/:sid/burndown`|Viewer+|
|`POST`|`/api/projects/:pid/fields`|Admin+|
|`PATCH`|`/api/fields/:fid`|Admin+|
|`DELETE`|`/api/fields/:fid`|Admin+|

### COMMENTS, NOTIFICATIONS, ACTIVITY AND SAVED VIEWS

|**METHOD**|**PATH**|**WHO CAN CALL IT**|
|---|---|---|
|`POST`|`/api/tasks/:tid/comments`|Member+|
|`PATCH`|`/api/comments/:cid`|Author (Member+)|
|`DELETE`|`/api/comments/:cid`|Author (Member+) or Admin+|
|`POST`|`/api/tasks/:tid/links`|Member+|
|`DELETE`|`/api/links/:lid`|Member+ (creator or Admin+)|
|`PUT`|`/api/tasks/:tid/watch`|Viewer+|
|`DELETE`|`/api/tasks/:tid/watch`|Viewer+|
|`GET`|`/api/projects/:pid/activity`|Viewer+|
|`GET`|`/api/notifications`|Viewer+|
|`POST`|`/api/notifications/read`|Viewer+|
|`GET`|`/api/projects/:pid/views`|Viewer+|
|`POST`|`/api/projects/:pid/views`|Member+|
|`DELETE`|`/api/views/:id`|Owner of the view, or Admin+|

### ATTACHMENTS AND RELATIONS

|**METHOD**|**PATH**|**WHO CAN CALL IT**|
|---|---|---|
|`POST`|`/api/tasks/:tid/attachments`|Member+|
|`GET`|`/api/attachments/:id`|Viewer+|
|`DELETE`|`/api/attachments/:id`|Uploader (Member+) or Admin+|
|`POST`|`/api/tasks/:tid/relations`|Member+|
|`DELETE`|`/api/relations/:id`|Member+|
# 10 User experience

## 10.1 Principles

|**PRINCIPLE**|**IN PRACTICE**|
|---|---|
|**Speed**|Every common action completes in under a second and never blocks the screen; large projects load in pages.|
|**Keyboard-first**|N creates, / searches, Ctrl+K opens the command palette, [ toggles the sidebar, ? lists shortcuts; every drag has a keyboard alternative.|
|**Good starting settings**|A new project can be used straight away, with ready-made statuses, views and roles.|
|**Simple first**|The screen shows the basics; filters, saved views, fields and sprints appear when someone needs them.|
|**Safe**|Destructive actions confirm; conflicts are caught, not overwritten silently; archived data is read-only.|
|**Usable by everyone**|Colour is never the only signal; contrast meets AA; focus is always visible; motion respects user settings.|

## 10.2 Screen inventory

Every screen must design and test the listed states in addition to its normal state.

|**SCREEN**|**ROUTE**|**PURPOSE AND MAIN ELEMENTS**|**STATES TO DESIGN**|
|---|---|---|---|
|**Sign in**|`/login`|Email and password, link to forgot password, link to invite acceptance|Wrong credentials, too many attempts, loading|
|**First-run setup**|`/setup`|Create the owner and workspace on an empty system|Validation errors; unavailable once an owner exists|
|**Forgot and** **reset password**|`/forgot, /reset/:token`|Request a link; set a new password|Same confirmation for any address; expired or used link|
|**Accept** **invitation**|`/invite/:token`|Show workspace and role; create or join with an account|Invalid, expired, wrong account|
|**Home**|`/w/:ws`|My work, project progress, team workload, recent activity|Empty workspace with first-project prompt|
|**My tasks**|`/w/:ws/my-tasks`|Tasks across projects grouped Overdue, Today, Upcoming, No date, Done this week|Nothing assigned|
|**Inbox**|`/w/:ws/inbox`|Notifications with unread filter, mark all read, reminders|Empty, loading, error|
|**Project views**|`/w/:ws/p/:key/{list|boar` `d|backlog|timeline|calend` `ar|daily}`|Toolbar (search, filters, group, sort, saved views, new task) above the chosen view; task panel opens from the right|Empty project, no matches, loading page, error with retry, archived banner|
|**Task panel**|`?task=n`|All task fields, subtasks, relations, files, comments, activity, watch, copy link, delete|Conflict dialog, permission-limited read-only, unsaved edit|
|**Project** **settings**|`/w/:ws/p/:key/settings`|Details, statuses, labels, custom fields, archive, delete|Confirmation dialogs; last open or done status protected|
|**Workspace** **settings**|`/w/:ws/settings`|General, members and roles, invitations, reset links, delete workspace|Last owner protected|
|**Account**|`/account`|Profile, theme, email notifications, password change, sign out|Wrong current password|
|**Command** **palette**|`Ctrl or Cmd + K`|Search tasks across projects; navigation and actions|No results, loading|
|**Planned** **screens**|`various`|Table view, workload, roadmap, dashboards, reports, automation builder, API tokens and webhooks, docs, goals, forms, time sheets, audit log, administration console, import wizard|Each needs empty, loading, error and permission-denied states|

## 10.3 Interface standards

- Every list, board, calendar and panel has an empty state that explains what belongs there and offers the next action.

- Loading shows grey placeholders in the shape of the final screen; operations over 1 second show progress; nothing blocks the whole screen except confirmation dialogs.

- Errors say what happened and what to do, never show codes alone, and keep the person's unsaved input.

- Destructive actions use a confirmation that names the item; irreversible ones require typing the name.

- A change shows on screen at once; if the server refuses it, the screen goes back and says why.

- Every pointer interaction (drag, resize, menus) has a keyboard equivalent and a spoken announcement of the result.

- Colour is never the only signal; text and controls meet 4.5:1 contrast in light and dark themes; focus is always visible; motion respects the reduced-motion setting.

- Layouts work from 360 px; tables scroll inside their container; dialogs become full-screen sheets on phones.

- Dates show in the person's locale; relative times ("2 hours ago") carry the exact time in a tooltip and accessible label.

## 10.4 Key user journeys

|**JOURNEY**|**STEPS**|**SUCCESS MEASURE**|
|---|---|---|
|**Get started**|Open the site, create the owner account and workspace, create a first project, add three tasks, invite a teammate with a link.|Under 5 minutes to first task; the invited person lands on the right workspace.|
|**My day**|Open My Tasks, see overdue and due today, open a task, update status, comment with a mention, finish.|Fewer than 5 clicks to update a task from the home screen.|
|**Plan a sprint**|Open Backlog, create a sprint, drag tasks in, set story points, start it, watch the burndown, complete and carry over.|The sprint can be planned and started in under 3 minutes.|
|**Review progress**|Open Home, scan project progress and workload, open the timeline, drag a bar to reschedule, export to Excel.|A weekly status needs no data re-entry elsewhere.|
|**Administer**|Invite with a role, claim an imported person, reset a colleague's|Every admin task is possible without|
|**access**|password with a one-time link, change a role.|developer help.|
# 11 Quality and acceptance

## 11.1 Test strategy

|**LAYER**|**WHAT IT COVERS**|**WHEN**|
|---|---|---|
|**API and logic tests**|77 automated tests run against a real PostgreSQL database: authentication, sessions, rate limits, invitations, roles, isolation, projects, tasks, relations, sprints, custom fields, recurrence, files, email, pagination, conflicts, markdown and date logic.|Every change (CI)|
|**Browser tests**|17 end-to-end scenarios in Chromium: setup, task work, markdown safety, files, dependencies, board drag and keyboard moves, filters and bulk edits, conflicts between two users, invitations and live notifications, password reset by email, sprints, timeline drag, custom fields, recurrence, phone layout.|Every change (CI)|
|**Accessibility scans**|axe WCAG 2.1 A and AA scan of every main screen in light and dark themes; serious or critical findings fail the build.|Every change (CI)|
|**Performance** **benchmark**|Script seeds 20,000 tasks and reports latency and payload size for key requests.|Before each version is published|
|**Security review**|Independent penetration test; dependency vulnerability scanning.|Before security controls for large organisations features and general availability|
|**Manual accessibility** **audit**|Screen-reader testing with NVDA and VoiceOver; keyboard-only walkthrough.|Before general availability|
|**User acceptance**|Pilot with 3–5 real teams for 4 weeks; track activation, time to first task and satisfaction.|Before each major version|

## 11.2 Acceptance scenarios

End-to-end scenarios that must pass. Scenarios marked "Planned" apply when their module is built.

|**ID**|**SCENARIO**|**EXPECTED RESULT**|
|---|---|---|
|`T-01`|A visitor opens an empty system, creates the owner and workspace, then a second visitor tries to register without an invitation|First succeeds; second is refused|
|`T-02`|Wrong password for a real and for an unknown email|Identical message and similar timing; the eleventh attempt in 15 minutes returns 429|
|`T-03`|Administrator invites a viewer by email; the invitee signs up; the viewer opens a task and tries to edit it|Read access works; every write returns 403|
|`T-04`|Two members edit the same task title at once, then different fields at once|First case offers keep or overwrite; second saves both without conflict|
|`T-05`|Create a blocking chain A blocks B blocks C, then make C block A|Refused with a clear message; no relation is stored|
|`T-06`|Complete a monthly recurring task dated 31 January twice quickly|Exactly one new task dated the last day of February|
|`T-07`|Start a sprint while another is active; complete a sprint choosing a planned sprint for unfinished tasks|First refused; second moves the tasks and freezes the snapshot|
|`T-08`|Upload an SVG and an HTML file, then open them|Both download; neither renders or runs|
|`T-09`|Delete a status used by tasks, then the last Done status|First asks for a replacement; second refused|
|`T-10`|Archive a project, then try every write inside it|All refused with an archived message|
|`T-11`|Seed 10,000 tasks; open the list and board; scroll|Usable within 1 second; no frame stalls; the page only draws the rows on screen|
|`T-12`|Complete a main flow using only the keyboard and a screen reader|All actions reachable and announced; no serious accessibility findings in light or dark|
|`T-13`|Remove the last owner, delete a workspace without typing its name|Both refused|
|`T-14`|Planned: automation rule that sets a due date when status changes, run twice on the same event|Applies once; run log shows one success and one duplicate skipped|
|`T-15`|Planned: webhook endpoint returns errors for a day|Retried on schedule, then paused; owner notified; resend works after fixing|
|`T-16`|Planned: import 1,000 rows with 20 invalid, then undo|Dry run lists the 20 errors; import creates 980; undo removes them|
|`T-17`|An Admin creates a second workspace; a Member tries to; a person outside a workspace calls its endpoints|Admin succeeds and becomes Owner; Member is refused (403); outsider gets 404 on every endpoint|
|`T-18`|An Admin removes a member, tries to remove an Owner, and a member leaves; the last Owner tries to leave|First and third succeed; second is refused; fourth is refused|
|`T-19`|Planned: call the public API with a token and no Origin header, and with a cookie from another site|Token call succeeds; cookie call is refused|

## 11.3 Definition of done

All acceptance criteria met and demonstrated.

Automated tests added for new behaviour, including permission and failure paths.

No serious or critical accessibility findings; keyboard path exists.

Works in light and dark themes and at phone width.

- Migrations are forward-only, tested on a copy of production-like data, and documented.

- README and in-product help updated; change notes written.
# 12 Risks, assumptions and open questions

## 12.1 Risks

|**RISK**|**IMPACT**|**MITIGATION**|
|---|---|---|
|The required breadth is large; building everything at once dilutes focus.|**High**|Prioritise by the priority column and pilot feedback; keep the simple, fast experience as the differentiator; resist one-off requests.|
|Performance is proven to 20,000 tasks on one instance, not at production scale.|**Medium**|Load test to the NFR targets before rollout to large organisations; add caching and read replicas if needed.|
|Files stored in the database grow it quickly.|**Medium**|Quota in place; object storage is planned; monitor database size.|
|Security expectations of larger customers (SSO, audit, pen test).|**High**|Build the large-organisation controls early; schedule the penetration test early.|
|Switching cost keeps teams in their current tool.|**High**|Import from other tools and CSV; export always available.|
|Single-instance design limits horizontal scaling.|**Medium**|Move sessions and rate limits to a shared store; run the email and automation workers separately.|
|Team capacity versus roadmap ambition.|**High**|Deliver by priority order; cut scope, not quality.|
|Product name conflicts with an existing trademark.|**Medium**|Clearance check (FR-BRN-02) before public launch.|

## 12.2 Assumptions

- Primary segment is teams of 5–500 people that need structured project and sprint work without the weight of a large suite overhead.

Customers accept either managed hosting or self-hosting on a standard Node and PostgreSQL stack.

- English is the launch language; right-to-left and translations follow demand.

## 12.3 Dependencies

SMTP provider for email (any standard provider).

Object storage service for large files.

Identity providers for SSO and third-party APIs for integrations.

- Legal review of the product name, terms and data-processing agreement.

- Pilot customers for validation of activation and usability targets.

## 12.4 Open questions for the product owner

Commercial model: hosted subscription, self-hosted licence, or both? This drives billing, plan limits and support scope (FR-ADM-06).

- Primary audience: internal use for the close-out programme first, or a commercial product from the start?

- Compliance regimes in scope (for example GDPR, Nigeria NDPA, SOC 2) and required data-residency options.

- Mobile approach: installable web app first, or native apps?

- Integration priorities: which chat, code and calendar tools matter most to the first customers?

- Is a public app directory and third-party marketplace a goal, or are first-party integrations enough?
# Appendix A. Requirement status summary

|171 requirements across 22 modules:**75 built**(44%),**4 partial**,**92 planned**(54%).||
|---|---|
|Accounts and authentication|9/15|
|Workspaces, members and invitations|6/12|
|Projects, statuses and labels|6/9|
|Tasks|9/16|
|Subtasks, dependencies and recurrence|5/8|
|Custom fields|4/7|
|Views|7/13|
|Sprints and agile planning|6/10|
|Search, filters and saved views|5/9|
|Collaboration|4/7|
|Notifications and email|5/8|
|Files and links|4/7|
|Dashboards and reporting|2/6|
|Import and export|2/6|
|Automation and workflows|0/6|
|Time tracking and capacity|0/4|
|Docs, goals and forms|0/4|
|Integrations and public API|0/6|
|Security and administration|0/6|
|AI-assisted work (exploratory)|0/5|
|Mobile experience|0/5|
|Brand and platform housekeeping|1/2|

Built Partial Planned

# Appendix B. Traceability from business requirements

|**BUSINESS REQUIREMENT**|**COVERED BY**|
|---|---|
|`BR-01`|TSK, PRJ, VWS, RPT, TIM|
|`BR-02`|TSK, REL, FLD, VWS, SPR, COL, NTF, AUTO, INT, RPT, DOC, TIM|
|`BR-03`|VWS, SRC, TSK, section 8 (performance and usability)|
|`BR-04`|AUT, WSP, ADM, section 8 (security), section 7 (rules BRL-23 to BRL-26)|
|`BR-05`|Section 8 (maintainability), section 9 (single service and database)|
|`BR-06`|Section 8 (accessibility), section 10 (interface standards)|
|`BR-07`|IMP|
|`BR-08`|INT, AUTO, NTF, IMP|
|`BR-09`|IMP-02, VWS-06, BRN (naming supports every business requirement)|
|`BR-10`|MOB, AI|

# Appendix C. Keyboard shortcuts

|**KEYS**|**ACTION**|
|---|---|
|`N`|Create a task|
|`/`|Focus search|
|`Ctrl or Cmd + K`|Open the command palette|
|`[`|Collapse or expand the sidebar|
|`?`|Show shortcuts|
|`Esc`|Close dialogs, menus and the task panel|
|`Ctrl + Enter`|Save a form, send a comment|
|`Shift + Left or Right`|Move a board card to the neighbouring column; move a timeline bar by one day|
|`Shift + Up or Down`|Shorten or lengthen a timeline bar by one day|

# Appendix D. Glossary

|**TERM**|**MEANING**|
|---|---|
|**Workspace**|The top-level space for a team: members, projects and settings. The security boundary.|
|**Project**|A body of work with its own key, statuses, labels, fields and sprints.|
|**Task**|A unit of work identified as KEY-n. May have subtasks, comments, files and relations.|
|**Status category**|To do, In progress or Done. Lets reports treat custom status names consistently.|
|**Sprint**|A time-boxed period for a chosen set of tasks, with a goal, dates and burndown.|
|**Backlog**|Tasks not assigned to any sprint.|
|**Story points**|A relative size estimate used for sprint planning and burndown.|
|**Burndown**|Remaining work plotted over a sprint against an ideal line.|
|**Relation**|A link between tasks: blocks, relates to, duplicates.|
|**Placeholder member**|A person imported from the legacy data who has not signed up yet; claimable through an invitation.|
|**Saved view**|A stored tab, filter, grouping and sort that can be private or shared.|
|**Digest**|A single email that batches several notifications for one person.|
|**API**|A documented way for other programs to read and change data in Cortex Tracker.|
|**Webhook**|A message Cortex Tracker sends to another system's web address when something changes.|
|**Token**|A secret string a program uses instead of a password to call the API.|
|**Single sign-on (SSO)**|Signing in with the organisation's own account system. SAML and OpenID Connect are the two standard ways to do it.|
|**SCIM**|A standard way for an organisation's account system to create and remove users automatically.|
|**HMAC signature**|A code added to a message that lets the receiver check it came from Cortex Tracker and was not changed.|
|**Cursor pagination**|Loading a long list in pages, each page starting where the last one ended.|
|**WCAG 2.1 AA**|The accessibility standard for web content that this product must meet.|
|**Audit log**|A permanent record of who did what and when, which nobody can edit.|
# Appendix E. Review log resolutions

How each point in the BRD inconsistency log (34 findings) was handled in version 2.1. "Decided" marks answers the product owner gave in conversation.

|**REF**|**OUTCOME**|**WHAT CHANGED**|
|---|---|---|
|`INC-01`|Applied|Matrix and FR-WSP-06 now say Admins remove non-owners, only Owners remove Owners, anyone can leave. This matches the code; the earlier API table was wrong.|
|`INC-02`|Applied|FR-FIL-03 and the matrix: uploader or Admin+ may remove a file.|
|`INC-03`|Applied|API table lists a real minimum role for every endpoint, read against the code. New rule BRL- 23 requires a workspace-membership check on every workspace endpoint.|
|`INC-04`|Decided and built|Only an Admin or Owner of an existing workspace can create one. Server refuses others (403); the New workspace menu item is hidden for them; a person with no workspace sees a message to ask an admin. Tested.|
|`INC-05`|Applied|Member list is Viewer+; emails only for Admin+ (matches the code).|
|`INC-06`|Applied|Matrix row for deleting one's own comment.|
|`INC-07`|Applied|BRL-17: origin check applies to cookie requests only; token calls skip it. Test T-19.|
|`INC-08`|Applied|Section 6.18 says /api is the application's own set and /api/v1 the stable public set. Excel export is made in the browser (FR-IMP-01).|
|`INC-09`|Applied|The data dictionary now reads the final saved-view constraint: all six view types. The table view is added when built.|
|`INC-10`|Applied|Reminders are worked out when the Inbox opens and are not stored; email reminders belong to FR-NTF-07. One list of notification types in section 7.3.|
|`INC-11`|Applied|Invitation notification rows added (recipient, in app, email).|
|`INC-12`|Decided|FR-WSP-11 is Must; the default is West Africa Time (Africa/Lagos, UTC+1, no daylight saving), changeable by an Admin. BRL-07 reads due time in the workspace zone. Foundations tier added to the dependency map. Not built yet.|
|`INC-13`|Applied|FR-TSK-10 states the member rule, notification rule, filters and a migration from the single assignee.|
|`INC-14`|Applied|FR-TSK-15 renamed Trash (soft delete); task state machine has a Trashed state; BRL-14 says what is true today. Planned columns replace the invented task_trash table.|
|`INC-15`|Applied|Legacy import added to the entity list (23); audit_log.detail is jsonb; api_tokens has scopes (list); users.email shown as unique when present (from the code). Estimate limit is enforced by the server, as BRL-06 says.|
|`INC-16`|Decided and partly built|A workspace is never deleted automatically; only an Admin or Owner deleting it by name does it (built, tested; Admins were not allowed before). The 14-day restore before purge is still to build (BRL-24).|
|`INC-17`|Applied|Planned limits moved into section 7.1 as BRL-25. BRL-26 says every limit is a default that policy may tighten, never loosen.|
|`INC-18`|Decided and partly built|Strong passwords like a password manager: 12 characters minimum, common, repetitive, sequence and email-based passwords refused, strength bar and a "Suggest a strong password" button on every password field (built, tested). Breach-list check and reuse warning still to build (FR-AUT-15).|
|`INC-19`|Applied|Subtasks nest to 5 levels; roll-up rules stated in FR-TSK-12.|
|`INC-20`|Applied|Webhooks use a per-task sequence number; each attempt is signed with its own time; a failing event does not block later ones.|
|`INC-21`|Decided and built|Keys changed to Shift+Left/Right to move a card or bar and Shift+Up/Down to shorten or lengthen a bar. Browser tests updated and passing. The M menu (FR-VWS-13) is still to build. Whether Alt+Arrow really triggered back/forward could not be tested here, because automated browsers do not run the browser's own shortcuts; Shift+Arrow avoids the question.|
|`INC-22`|Applied|FR-IMP-03: export as Excel and CSV; the CSV export uses the import columns.|
|`INC-23`|Applied|Section 1 now shows built, partly built and planned separately, matching Appendix A.|
|`INC-24`|Applied|Audit log capability is "To build"; the activity feed is named as what exists today; section 6.19 heading corrected.|
|`INC-25`|Applied|Capability list says a title and key search exists; FR-SRC-06 says what it adds.|
|`INC-26`|Applied|Search target is under 200 ms at 20,000 tasks in both places; the baseline is stated as 28 to 114 ms per page.|
|`INC-27`|Applied|Mobile is now module MOB with five numbered requirements, in the count and in Appendix A.|
|`INC-28`|Applied|BR-10 added for mobile and assisted features; trace updated; naming (BRN) is traced to BR- 09.|
|`INC-29`|Applied|Dependency map has a Foundations tier and corrected dependencies (workload and sprint capacity wait for time tracking).|
|`INC-30`|Applied|Wording changed to "no automated findings" with the manual audit named as still to do.|
|`INC-31`|Applied|Footer and cover show 2.1.|
|`INC-32`|Applied|Programme references use "close-out programme".|
|`INC-33`|Partly applied|Version dates fixed. Product owner and approver names are left blank because they need real people.|
|`INC-34`|Applied|Wider columns and wrapping for long names; typos fixed; "Won't" noted as unused rather than defined without an example.|
