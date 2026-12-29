# Remedage project terms and conditions

**Draft for project and legal review**

This document describes the intended terms for using and operating the Remedage
multi-feature platform. It is not legal advice and is not yet a signed customer
agreement. Before a production launch, a qualified legal or compliance
professional should review it for the hospital's jurisdiction, clinical
regulatory requirements, contract law, privacy law, and data-processing
obligations.

## 1. Project scope

Remedage is a multi-tenant healthcare operations platform operated by the
creator/main administrator for hospitals and their authorized staff. The
platform combines:

- **Project portal:** central sign-in, active-hospital switching, assigned
  service navigation, staff tasks, hospital events, and session management.
- **Creator console:** platform-superadmin provisioning of hospitals, users,
  service availability, staff assignments, and administrative activity.
- **Hospital console:** hospital administration, staff invitations, enabled
  service visibility, staff tasks, and hospital events.
- **MedDocs:** reusable clinical documentation templates and workflows,
  hospital-private editable copies, system templates, workflow previews,
  workflow entry, and reusable documentation structures.
- **PtManage:** canonical patient records, patient search and intake,
  treatments, care workflow stages, patient summaries, reusable MedDocs flow
  access, versioned patient-specific documents, document finalization,
  correction lineage, archive, print/PDF, and local Word export.
- **Scheduler:** calendar scheduling, day/week/upcoming views, patient
  assignment, categories, reusable event templates, IANA time zones,
  daylight-saving handling, reminders, automation settings, delivery status,
  and idempotent patient-reference sync from PtManage.
- **StockManager:** hospital inventory for products, drugs, and equipment,
  batch/expiry tracking, equipment status, low-stock/expiry summaries,
  receipts, issues, adjustments, write-offs, and an immutable movement ledger.
- **Platform API:** Auth0 OIDC login, opaque portal sessions, CSRF protection,
  hospitals, memberships, service grants, roles, invitations, audit events,
  staff tasks, and hospital events.

Each feature is a separate frontend/API/database pair. The platform's central
registry controls identity and access, while each feature API remains
responsible for authorization and tenant isolation on every operation.

## 2. Parties and account roles

The **creator/provider** operates the platform and controls the
`platform_superadmin` role. The **hospital** is the tenant and data controller
or responsible organization for its records. Authorized **hospital users**
use the portal and assigned services. A hospital may have a **hospital
administrator** for local staff administration, subject to the platform's
approved role model.

The current approved role model is:

- `platform_superadmin`: creator/provider administration, hospital/service
  provisioning, and all service actions.
- `doctor_nurse`: read/write access to granted services.
- `admin`: read-only access to granted services.
- Hospital administrator: local staff invitation/administration as allowed by
  the platform, but not a substitute for API-side authorization.

Only the provider superadmin can assign or revoke staff service roles in the
first approved iteration. A user may be assigned to one active hospital
membership in the current model.

## 3. Eligibility and authorized use

Users must:

- be authorized by the hospital to use the platform;
- use accurate account and hospital information;
- keep credentials and session access confidential;
- use only the services and hospital context granted to them;
- follow the hospital's clinical, privacy, security, and record-management
  policies; and
- use synthetic or anonymized data in development and tests.

The platform may not be used to:

- access another hospital's data or another user's account;
- bypass service grants, hospital membership, CSRF, or API authorization;
- alter audit records or movement ledgers to conceal activity;
- upload malicious code, exploit vulnerabilities, or disrupt availability;
- scrape, reverse engineer, resell, or repurpose protected data;
- enter real patient data into local development, test, demo, or unapproved
  environments; or
- use the platform for emergency response or as the sole source for urgent
  clinical decision-making.

## 4. Service availability and intended use

Remedage is a workflow and record-management tool. It does not itself provide
diagnosis, treatment, emergency care, laboratory analysis, medication
verification, or clinical judgment. A qualified healthcare professional
remains responsible for:

- confirming patient identity;
- verifying clinical information;
- reviewing diagnoses and treatment plans;
- checking medication, dose, allergy, interaction, and batch information;
- determining whether a schedule or reminder is appropriate;
- ensuring that equipment is safe and suitable for use;
- and making final clinical and operational decisions.

The platform may be unavailable during maintenance, outages, upgrades,
security incidents, database failures, dependency failures, or provider
outages. No service-level agreement or guaranteed uptime is established by
this draft.

## 5. Patient records and source of truth

PtManage is the canonical source for patient identity and patient records.
The stable PtManage patient ID is the cross-service patient reference.
Scheduler receives only the stable patient ID and display name it needs;
Scheduler does not copy clinical details. MedDocs owns reusable flow
definitions, while PtManage owns patient-specific document instances and
content.

Hospital users must not rely on name matching to connect patient records.
Future external imports require explicit source IDs, hospital/workspace
mapping, validation, review, and a retry-safe import path. A name-only
matching process is not an approved integration method.

Patient-specific documents:

- are linked to a stable PtManage patient ID and hospital ID;
- reference a MedDocs flow ID/version;
- store a content snapshot and lifecycle status;
- use `draft`, `final`, and `archived` states;
- may be corrected through auditable new versions;
- and must not be deleted merely to hide an error when a correction lineage is
  required.

## 6. Data ownership and processing

The hospital retains ownership or control of its patient and operational
records, subject to applicable law and contracts. The provider may process
data only to operate, secure, support, improve, or legally comply with the
platform, and only under an approved data-processing agreement.

The platform stores data across separate PostgreSQL services:

- Platform API: identity, hospitals, memberships, grants, sessions, audit
  events, tasks, and events.
- MedDocs: reusable template/workflow definitions and hospital-private flow
  ownership.
- PtManage: patients, treatments, patient-specific documents, and summaries.
- Scheduler: schedules, categories, templates, patient references, reminders,
  and delivery metadata.
- StockManager: inventory items, drug batches, equipment assets, and movement
  ledger.

The provider must not use clinical content for advertising or unrelated
product analytics. Any aggregate analytics must be de-identified or
anonymized and approved for the intended purpose.

## 7. Privacy, confidentiality, and minimum access

Users and the provider must protect confidential and identifying information.
Access must be limited to:

- the user's active hospital;
- granted services;
- the user's role and permitted action; and
- the minimum data necessary for the task.

The platform's UI may hide unavailable actions, but authorization is enforced
by each API on every protected query and mutation. A link or hidden button is
not authorization.

The provider must maintain a privacy notice and a data-processing agreement
before production use. The agreement should identify:

- data categories and purposes;
- controller and processor roles;
- subprocessors;
- cross-border transfers;
- retention and deletion;
- breach notification;
- audit and cooperation rights;
- backup and recovery;
- and incident response.

## 8. Security responsibilities

The provider is responsible for the security of the platform's application,
infrastructure, secrets, database configuration, backups, patching, monitoring,
and incident response within the agreed service boundary.

The hospital is responsible for:

- authorized user onboarding/offboarding;
- accurate role and service assignments;
- secure devices and networks;
- staff training;
- local policies and clinical review;
- and prompt reporting of suspected misuse or compromise.

Users must promptly report lost credentials, suspicious sessions, unauthorized
access, data disclosure, or suspected malware.

The current local-development posture is not a production security posture.
Development APIs bind to loopback, the local bypass session requires explicit
development flags and a loopback client, and local databases are for synthetic
or anonymized data only.

## 9. Backups, retention, and deletion

The platform must maintain an approved backup, restore, retention, archival,
and deletion schedule before production patient data is exposed beyond
localhost. The current repository documents:

- logical PostgreSQL backups for the platform and feature databases;
- restore and restore-drill procedures;
- draft retention defaults;
- encrypted backup requirements;
- and a draft patient-document deletion workflow.

Retention periods must be confirmed by the hospital's compliance officer and
jurisdiction. Clinical records, audit events, inventory movements, schedules,
and backups may have different required periods. Deletion or anonymization
must use stable IDs and hospital scope, never name matching.

Backups may retain deleted or corrected data until they expire. A backup
restore may therefore restore historical data that is no longer visible in the
live application. Restore procedures must preserve cross-service identifier
consistency.

## 10. Integrations and third parties

The platform currently uses Auth0 for OIDC identity and may use third-party
email or messaging providers for reminders. Future integrations must:

- use authenticated server-to-server contracts;
- use explicit stable identifiers;
- enforce hospital and service authorization;
- avoid browser-to-database access;
- be safe to retry;
- document source of truth;
- and have an approved privacy/security review.

The provider is not responsible for a third-party service's outage or
security failure except to the extent required by the applicable contract.
The hospital remains responsible for approving the use of any third-party
integration.

## 11. Intellectual property and configuration

The provider retains platform software, infrastructure, and reusable
implementation rights, subject to any separate license agreement. A hospital
retains rights to its entered content and lawful data, subject to the
platform's processing rights.

Hospital-private MedDocs flows are private to that hospital and authorized
users. A hospital may use a system template directly or fork it into a private
editable flow. Editing one hospital's flow does not change another hospital's
copy.

No content or configuration is licensed for use outside the approved
hospital/account context unless a separate written agreement permits it.

## 12. Prohibited clinical and operational reliance

The platform must not be treated as:

- a substitute for professional clinical judgment;
- an emergency communication system;
- a medication dispensing or administration system;
- a replacement for equipment inspection or maintenance;
- a sole inventory control record;
- a guarantee that a reminder was delivered;
- or evidence that a patient received care merely because an event was
  scheduled.

Users must verify critical information independently and follow hospital
protocols.

## 13. Suspension, termination, and data return

The provider may suspend or terminate access for:

- security incidents;
- unauthorized access;
- breach of these terms;
- non-payment if a paid agreement applies;
- legal or regulatory requirements;
- or end-of-life of a service.

The provider should give notice where practicable. A hospital's data-return,
export, deletion, and transition obligations must be stated in a signed
production agreement. This draft does not establish a data-export format or
timeline.

## 14. Disclaimer and limitation of liability

To the maximum extent permitted by law:

- the platform is provided on an "as available" and "as implemented" basis;
- no warranty is made that the platform is error-free, uninterrupted,
  clinically complete, or suitable for every hospital;
- the provider is not liable for clinical decisions made by users;
- and the provider is not liable for third-party provider outages or
  integrations beyond the applicable contract.

A signed production agreement must replace this draft and set the enforceable
liability cap, exclusions, indemnities, insurance, service levels, and
regulatory responsibilities.

## 15. Changes to these terms

The provider may update these terms for lawful platform changes, new
features, security requirements, or legal obligations. Production users
should receive notice and, when required, consent before material changes.
The current project contract in `platform-identity-patient-contract.md`
remains the source of truth for approved identity, patient, and integration
decisions.

## 16. Acceptance and review

Before production use, the project owner and hospital representatives should:

1. approve the final terms;
2. approve the privacy notice and data-processing agreement;
3. approve the clinical and operational use policy;
4. approve the retention/deletion schedule;
5. approve the security and incident-response plan;
6. approve the backup/recovery plan;
7. approve the Auth0 production tenant and exact redirect URLs;
8. approve the roles and service-grant model;
9. sign any customer or hospital agreement; and
10. obtain legal/compliance review for the jurisdiction.

Until those approvals are complete, this document is a project-level
requirements draft, not a production customer agreement.
