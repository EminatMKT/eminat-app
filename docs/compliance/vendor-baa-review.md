# Vendor suitability and BAA decision register
Reviewed 2026-10-28 using current official sources and reviewed source flows. Availability is not execution. No agreement was signed or accepted. **Every executed BAA below remains NOT VERIFIED**; absence in available searches is not proof none exists. PHI exposure depends on entity/activity context and may exist without a diagnosis.

| Vendor / actual service | PHI/ePHI exposure | BAA availability | Executed evidence | Current suitability | Exact business action |
| --- | --- | --- | --- | --- | --- |
| Supabase Auth/Postgres/private archive/backups | POSSIBLE | AVAILABLE, eligible HIPAA arrangement | NOT VERIFIED | REQUIRES REVIEW | Obtain executed BAA, confirm HIPAA add-on and High Compliance scope/configuration, region, SSL/network/logging/PITR controls; approve any cost separately. |
| Vercel LILLY API/hosting/runtime logs | POSSIBLE | AVAILABLE, eligible Pro/Enterprise arrangement | NOT VERIFIED | REQUIRES REVIEW | Obtain account-specific executed agreement and covered project/services; confirm logs/retention/access and required configuration. |
| Hostinger public website / Portal host | POSSIBLE; static public content itself contains no patient records, Portal handles identity/member sessions | UNKNOWN | NOT VERIFIED | NOT SUITABLE FOR PHI under published hosting suitability statement | Owner/legal must resolve the authenticated Portal hosting scope and contract or approve an alternative in separate work; do not assume public-site hosting security authorizes PHI. |
| Resend patient verification, welcome, recovery, invoice, activation/renewal messaging | POSSIBLE; content confirms named/identified recipient's health-program billing/membership context | NOT AVAILABLE | NOT VERIFIED | NOT SUITABLE FOR PHI | Resolve PHI classification and move regulated messages to an eligible contracted provider, or approve and enforce a genuinely non-PHI redesign; changing branding alone is insufficient. No messaging behavior changed here. |
| Google Workspace Gmail/Drive/Docs used internally | POSSIBLE | AVAILABLE for covered functionality | NOT VERIFIED | REQUIRES REVIEW | Workspace administrator must produce accepted BAA/covered-domain evidence, current covered-functionality scope, access/sharing/retention controls. Do not infer Workspace coverage for consumer accounts. |
| Google Cloud services, if any beyond Workspace | POSSIBLE; exact deployment not verified | AVAILABLE for eligible services | NOT VERIFIED | REQUIRES REVIEW | Inventory actual GCP product/project and agreement separately. Workspace terms do not cover unrelated Cloud products automatically. |
| Google Fonts / outbound Maps links | POSSIBLE request metadata; no clinical payload observed | UNKNOWN for these services | NOT VERIFIED | REQUIRES REVIEW | Confirm actual products and patient-page metadata exposure; prohibit health information in URLs; assess asset self-hosting separately. |
| Intuit QuickBooks Online Accounting/OAuth/webhooks | POSSIBLE identified customer + membership billing | UNKNOWN; no QBO HIPAA BAA established | NOT VERIFIED | NOT SUITABLE FOR PHI under official QBO privacy guidance | Counsel/accounting must resolve whether this flow is PHI, necessity of identifiers/service descriptions and suitable accounting workflow; preserve billing until approved safe correction. |
| Meta Social lead/message integration and outbound WhatsApp links | POSSIBLE if people submit health details; precise content not inspected | UNKNOWN | NOT VERIFIED | REQUIRES REVIEW; no PHI suitability established | Confirm product scope/contracts, restrict campaigns/forms/messages to permitted non-sensitive intake, route clinical content to approved channels. No patient data sent for testing. |
| Metricool marketing use | POSSIBLE; connection to patient systems not verified | UNKNOWN | NOT VERIFIED | NOT SUITABLE FOR PHI under sensitive-data restrictions | Verify whether used in scope; keep patient data/exports out, document authorized non-sensitive campaign-only scope. |
| emc.health public logo image host | POSSIBLE browser request metadata; operator/contract scope not verified | UNKNOWN | NOT VERIFIED | REQUIRES REVIEW | Identify host/operator, access/log retention and whether patient-page referrers reveal sensitive context. |
| Monitoring/logging: Vercel, Supabase, Hostinger | POSSIBLE; UUIDs/metadata may remain sensitive | Per vendor above | NOT VERIFIED | REQUIRES REVIEW | Approve retention/access/review/export handling and redact free-form errors. No additional external monitoring SDK was established in reviewed source; not proof of absence account-wide. |
| Backup/object provider: Supabase | POSSIBLE database/auth content; current object bucket empty | AVAILABLE through eligible Supabase arrangement | NOT VERIFIED | REQUIRES REVIEW | Include backups/support/subprocessors in contractual scope. Independent file-backup destination remains unselected; no new vendor/resource created. |

## Resend: actual payload boundary
Source `patient-email-delivery.ts` sends recipient email, Corazón Salud branding and action links. Activation adds firstName; invoice notices add invoiceNumber; renewal adds expiresAt and verified-payment/renewal status. Verification/recovery links contain security-sensitive action data. No diagnosis, clinical notes, DOB, card/ACH data or patient PDF attachment is constructed in these patient-email functions, but the recipient plus health-program membership/payment context **cannot be certified as non-PHI**. Therefore the Resend issue remains a conditional regulated-use blocker, not closed by a claim that messages are generic.

Proposed minimum-necessary restrictions for owner/legal approval: no diagnoses, treatment detail, DOB, membership code, family identities, full invoice/Agreement/PDF attachment, or free-form clinical text in email; display details after authenticated access. Recipient and a branded healthcare relationship may still be PHI. Do not treat this proposed restriction as an already enforced PHI prevention boundary. No PHI or live email was sent in testing.

## Official evidence
- [Supabase HIPAA projects and required configuration](https://supabase.com/docs/guides/platform/hipaa-projects)
- [Vercel Pro BAA availability](https://vercel.com/changelog/hipaa-baas-are-now-available-to-pro-teams), [Vercel HIPAA guide](https://vercel.com/kb/guide/hipaa-compliance-guide-vercel)
- [Hostinger service suitability](https://www.hostinger.com/support/1583287-what-security-measures-does-hostinger-use/)
- [Resend security / no BAA](https://resend.com/security)
- [Workspace HIPAA](https://knowledge.workspace.google.com/admin/compliance/hipaa-compliance-with-google-workspace-and-cloud-identity), [current covered functionality](https://workspace.google.com/intl/en/terms/2015/1/hipaa_functionality/)
- [Intuit QBO HIPAA limitation](https://quickbooks.intuit.com/learn-support/en-us/help-article/insurance-medical-benefits/quickbooks-online-hipaa-compliant/L9HSimAH5_US_en_US)
- [Metricool sensitive-data restrictions](https://metricool.com/legal-terms/)

Meta BAA availability remains UNKNOWN: no authoritative executed or available in-scope BAA was established. This review does not generalize terms of one Meta product to another. Track decisions and agreement evidence in baa-tracking-register.md.

## Complimentary membership release boundary

This integration excludes the six proposed complimentary messages (invitation,
activation, expiration, suspension, revocation and reactivation). No complimentary
recipient, code, benefit detail or URL enters Resend or the mail outbox. Authorized
staff see a one-time code for delivery via an approved private channel. Eligibility
and status remain in the authenticated applications. Existing account verification
and paid communications are unchanged and retain the restrictions above.
Any later outbound feature requires a separate vendor and payload review.
