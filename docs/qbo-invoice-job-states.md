# QuickBooks invoice job states

When a patient asks to pay, LILLY creates one row in `sales_qbo_invoice_jobs` for that enrollment intent and moves it through a fixed set of states while it talks to QuickBooks. The states exist to prevent a second customer or a second invoice when a request fails halfway.

Code: `issuePatientQboInvoice` in `src/server/sales-native/quickbooks/automatic-invoice.ts`. State names: `INVOICE_STATE` in `src/server/sales-native/quickbooks/invoice-state/constants.ts`, which must match the `CHECK` on `sales_qbo_invoice_jobs.state`.

## States

"Retry" means that the patient asks for the invoice again.

| State | Meaning | What a retry does |
|---|---|---|
| `CLAIMED` | The job exists. Nothing was written to QuickBooks. | Starts over |
| `PRECHECKING` | This request owns the job and is about to write. No QuickBooks write has started. | Returns `PENDING_RECONCILIATION` |
| `CUSTOMER_WRITE_STARTED` | The request to create the customer was about to be sent, or was sent. The customer may exist. | Returns `PENDING_RECONCILIATION` |
| `CUSTOMER_LINKED` | The customer is known. Invoice creation has not started. | Returns `PENDING_RECONCILIATION` |
| `INVOICE_WRITE_STARTED` | The request to create the invoice was about to be sent, or was sent. The invoice may exist. | Looks for the invoice through its webhook event and links it. Never creates another |
| `INVOICE_CREATED` | The invoice exists; its payment link is not stored yet. | Fetches the link and finishes |
| `LINKED` | Finished. | Returns the invoice number |
| `NEEDS_REVIEW` | Allowed by the database. No code sets it today. | Returns `PENDING_RECONCILIATION` |

The move from `CLAIMED` to `PRECHECKING` is the lock (`advanceJob`, in `invoice-state/repository/advance`): it only succeeds while the row is still `CLAIMED`, so of two simultaneous requests only one continues. It must stay before every write to QuickBooks and to `sales_qbo_customer_bindings`.

## Defect fixed: jobs stranded in `PRECHECKING`

**Since:** the first version of automatic invoicing, commit `cba55a66` (2026-10-23).

**What happened:** the lock was taken before reading from QuickBooks. If any of those reads or checks failed (expired connection, QuickBooks unavailable, missing product, duplicate customer), the job stayed in `PRECHECKING`. Every retry then answered "pending", and nothing resumes a job from that state. The patient could not pay online and could not change the selected plan, because an existing job locks it.

**The fix:** all QuickBooks reads and checks now run first, and the lock is taken just before the first write. A failed read leaves the job in `CLAIMED`, so asking again starts over. If the cause is permanent (duplicate or inactive customer, missing product), every attempt fails until someone fixes it. The plan stays locked while the job exists. A family addition can only be retried from the portal on the day of its quote.

**Tests:** `prechecks.test.ts` and `lock.test.ts` in `src/server/sales-native/quickbooks/automatic-invoice/scenario/`, beside the existing `automatic-invoice.test.ts`.

## What can still stop a job

The fix does not cover failures after the lock. They still need a person, on purpose: repeating a write whose result is unknown could charge a patient twice.

- The process stops, or a database update fails, right after the lock: `PRECHECKING`.
- QuickBooks does not confirm the new customer, or the customer binding cannot be saved: `CUSTOMER_WRITE_STARTED`. If the customer already existed in QuickBooks and only the binding failed: `PRECHECKING`.
- The update that starts the invoice is refused, for example because the patient agreement is missing: `CUSTOMER_LINKED`.
- QuickBooks does not confirm the invoice and no webhook event arrives: `INVOICE_WRITE_STARTED`.
- The invoice was created but does not match the expected customer, amount, product or zero tax: `INVOICE_WRITE_STARTED`. Every retry fails.
- More than 100 invoices were created in QuickBooks after the job and before its own: `INVOICE_WRITE_STARTED`. Recovery only reads the first 100 events.
- The payment link is not available: `INVOICE_CREATED`. A retry asks for it again.

## Find stopped jobs

Read only. It returns no patient names or contact details. Jobs updated in the last 15 minutes are left out, because a request may still be running.

```sql
SELECT id, enrollment_intent_id, state, qbo_customer_id, qbo_invoice_id, created_at, updated_at
FROM public.sales_qbo_invoice_jobs
WHERE state IN ('PRECHECKING','CUSTOMER_WRITE_STARTED','CUSTOMER_LINKED',
                'INVOICE_WRITE_STARTED','INVOICE_CREATED','NEEDS_REVIEW')
  AND updated_at < now() - interval '15 minutes'
ORDER BY updated_at;
```

Jobs that keep failing before the lock stay in `CLAIMED`, and `updated_at` does not change with each attempt. To find them, run the same query with `state = 'CLAIMED'`. The reason is not stored or logged. Some of these patients may simply not have tried again.

`sales_qbo_invoice_job_events` keeps the first time each job made each transition. A repeated transition is not recorded again.

## Before releasing a stopped job

Releasing a job that already has an invoice charges the patient twice. Staff may have billed a stopped patient by hand, so do not look only for invoices created by LILLY.

1. Confirm that the fix described above is deployed. Without it, a released job can stop again for the same reason.
2. Search QuickBooks for **any** invoice or payment for this enrollment. Check the invoice number (`CS-` plus the first 16 hexadecimal digits, in capitals, of the SHA-256 of `enrollment_intent_id`), the private note `LILLY enrollment <enrollment_intent_id>`, and every invoice for the patient, including those staff created by hand. If one exists, **do not** release the job.
3. Check `sales_patient_qbo_manual` for the same enrollment intent or opportunity. If a row exists, **do not** release the job: the retry would be refused.
4. Search QuickBooks for customers with the patient's email, including inactive ones. More than one, or an inactive one, needs an accounting decision first.
5. Then, by state:

| State | If no invoice or payment exists |
|---|---|
| `PRECHECKING` | Can return to `CLAIMED`. If the customer binding failed, first check that the QuickBooks customer is not linked to another contact |
| `CUSTOMER_WRITE_STARTED` | Can return to `CLAIMED` once step 4 is clear. With one active customer, the retry finds and uses it |
| `CUSTOMER_LINKED` | Can return to `CLAIMED` after fixing the cause. The retry reuses the linked customer |
| `INVOICE_WRITE_STARTED` | Do not release it from this document. Confirm with accounting that the invoice was never created |
| `INVOICE_CREATED`, `LINKED` | Never release. The invoice exists, and returning to `CLAIMED` would create another |
| `NEEDS_REVIEW` | Do not release it from this document. No code sets this state, so find out who did |

Production data is not edited by hand: `AGENTS.md` allows writes to the production database only through migrations. Releasing jobs therefore needs its own reviewed migration, limited to the exact job ids and to the `state` and `updated_at` each one was reviewed with, so a job that moved in the meantime is left alone. Repeat steps 2 to 4 immediately before it is applied.

Production was checked on 2026-12-24 with a read-only count by state: 5 jobs, all `LINKED`, none stopped. Run the query again before relying on this.
