#!/usr/bin/env node
// Reusable, sanitized real-stack integration check for complimentary REDEMPTION_CODE
// issuance across every (plan, standard duration, beneficiary type) combination.
//
// Requires, already running against the SAME database:
//   - a local Supabase/Postgres instance with all complimentary migrations applied
//   - the LILLY (eminat-app) Next.js server, reachable at LILLY_API_BASE_URL
// This is a manual/integration script, not part of `pnpm vitest run` - it performs
// real HTTP requests against a live server and mutates real rows in whatever
// database LILLY_DB_URL/SUPABASE_SECRET_KEY point at. Run it only against a local
// or disposable QA database, never against production.
//
// Usage:
//   LILLY_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
//   LILLY_API_BASE_URL=http://127.0.0.1:3101/api/patient/v1/ \
//   ORG_ID=<organization uuid> ADMIN_MEMBER_ID=<SUPERADMIN sales_members.id> \
//   node scripts/qa/complimentary-cross-app-matrix.mjs
//
// Prints one PASS/FAIL line per combination and a final summary table.

import { createHash, randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const DB_URL = process.env.LILLY_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const API_BASE = process.env.LILLY_API_BASE_URL ?? 'http://127.0.0.1:3101/api/patient/v1/'
const ORG_ID = process.env.ORG_ID
const ADMIN_MEMBER_ID = process.env.ADMIN_MEMBER_ID
if (!ORG_ID || !ADMIN_MEMBER_ID) {
  console.error('ORG_ID and ADMIN_MEMBER_ID are required (a QA organization and a SUPERADMIN sales_members.id within it).')
  process.exit(1)
}

const PLANS = ['ESSENTIAL', 'PLUS', 'MAX']
const DURATIONS = [3, 6, 12]
const USER_TYPES = ['existing_identity', 'new_eligible']

const sha256Hex = (value) => createHash('sha256').update(value).digest('hex')
const randomCode = () => 'csco_' + Buffer.from(randomUUID() + randomUUID()).toString('base64url').slice(0, 43)
const randomHandle = () => 'cspt_' + Buffer.from(randomUUID() + randomUUID() + randomUUID()).toString('base64url').slice(0, 60)

function runSql(sql, vars) {
  const dir = mkdtempSync(join(tmpdir(), 'complimentary-matrix-'))
  const file = join(dir, 'statement.sql')
  try {
    writeFileSync(file, sql)
    const args = ['-X', '-q', '-v', 'ON_ERROR_STOP=1']
    for (const [key, value] of Object.entries(vars)) args.push('-v', `${key}=${value}`)
    args.push(DB_URL, '-f', file)
    const result = spawnSync('psql', args, { encoding: 'utf8' })
    if (result.status !== 0) throw new Error(`psql failed: ${result.stderr || result.stdout}`)
    return result.stdout
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

async function main() {
  const results = []
  for (const plan of PLANS) {
    for (const months of DURATIONS) {
      for (const userType of USER_TYPES) {
        const label = `${plan}/${months}M/${userType}`
        try {
          const outcome = await runCombination({ plan, months, userType })
          results.push({ label, ok: true, detail: outcome })
          console.log(`PASS ${label} -> membershipId=${outcome.membershipId} plan=${outcome.plan} durationMonths=${outcome.durationMonths}`)
        } catch (error) {
          results.push({ label, ok: false, detail: String(error?.message ?? error) })
          console.log(`FAIL ${label} -> ${String(error?.message ?? error)}`)
        }
      }
    }
  }
  const passed = results.filter((r) => r.ok).length
  console.log(`\n${passed}/${results.length} combinations passed against the real local stack.`)
  if (passed !== results.length) process.exitCode = 1
}

async function runCombination({ plan, months, userType }) {
  const email = `qa-matrix-${plan.toLowerCase()}-${months}m-${userType}-${randomUUID()}@example.invalid`.slice(0, 254)
  const contactId = randomUUID()
  const authId = randomUUID()
  const handle = randomHandle()
  const handleHash = sha256Hex(handle)
  const codePlain = randomCode()
  const codeHash = sha256Hex(codePlain)
  const requestKey = randomUUID()
  const payloadHash = sha256Hex(requestKey)

  const identityInsert = userType === 'existing_identity'
    ? `INSERT INTO sales_patient_identities(organization_id,auth_id,contact_id,source,approved_evidence) VALUES(:'org',:'auth_id',:'contact_id','APPROVED_LEGACY','qa-matrix-preexisting');`
    : ''
  runSql(
    `BEGIN;
     SET LOCAL request.jwt.claim.role='service_role';
     INSERT INTO sales_contacts(id,organization_id,owner_member_id,display_name,first_name,last_name,email,created_by,updated_by)
       VALUES(:'contact_id',:'org',:'admin','QA Matrix Patient','QA','Matrix',:'email',:'admin',:'admin');
     INSERT INTO auth.users(id,instance_id,aud,role,email,email_confirmed_at,confirmation_token,recovery_token,email_change_token_new,email_change,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
       VALUES(:'auth_id','00000000-0000-0000-0000-000000000000','authenticated','authenticated',:'email',now(),'','','','','','{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now());
     INSERT INTO auth.identities(provider_id,user_id,identity_data,provider,created_at,updated_at,last_sign_in_at)
       VALUES(:'auth_id',:'auth_id',jsonb_build_object('sub',:'auth_id','email',:'email','email_verified',true),'email',now(),now(),now());
     INSERT INTO sales_patient_sessions(handle_hash,auth_id,expires_at) VALUES(:'handle_hash',:'auth_id',now()+interval '1 hour');
     ${identityInsert}
     SELECT native_sales_complimentary_issue(:'org',:'admin',:'request_key',:'payload_hash',:'plan',:months,'QA cross-app matrix fixture',:'contact_id','QA matrix','REDEMPTION_CODE',:'code_hash',now()-interval '1 day',now()+interval '30 days');
     COMMIT;`,
    {
      contact_id: contactId,
      org: ORG_ID,
      admin: ADMIN_MEMBER_ID,
      email,
      auth_id: authId,
      handle_hash: handleHash,
      request_key: requestKey,
      payload_hash: payloadHash,
      plan,
      months,
      code_hash: codeHash,
    },
  )

  const preview = await callComplimentary(handle, codePlain, true)
  if (preview?.data?.fundingType !== 'COMPLIMENTARY' || preview.data.plan !== plan || preview.data.durationMonths !== months || preview.data.paymentRequirement !== 'WAIVED') {
    throw new Error(`unexpected preview response: ${JSON.stringify(preview)}`)
  }
  const activation = await callComplimentary(handle, codePlain, false)
  if (activation?.data?.status !== 'ACTIVE' || activation.data.plan !== plan || activation.data.durationMonths !== months) {
    throw new Error(`unexpected activation response: ${JSON.stringify(activation)}`)
  }
  return { membershipId: activation.data.membershipId, plan: activation.data.plan, durationMonths: activation.data.durationMonths }
}

async function callComplimentary(handle, code, preview) {
  const response = await fetch(new URL('complimentary', API_BASE), {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Patient ${handle}` },
    body: JSON.stringify({ code, preview }),
  })
  const body = await response.json()
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${JSON.stringify(body)}`)
  return body
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
