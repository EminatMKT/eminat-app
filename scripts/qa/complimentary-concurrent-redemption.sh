#!/usr/bin/env bash
# Genuine two-session concurrency exercise for native_sales_complimentary_redeem.
#
# The existing complimentary QA SQL (scripts/qa/complimentary-functional.sql,
# scripts/qa/complimentary-paid-compatibility.sql) runs as a single psql session, so it can
# only ever prove that `FOR UPDATE` appears in the function body -- it cannot prove the lock
# actually serializes two independent clients racing to redeem the exact same code. This
# script opens two *real* concurrent Postgres connections (two background `psql` processes)
# against the same locally-started Supabase Postgres that the rest of CI already runs
# against, and has them call `native_sales_complimentary_redeem` for the same org/code/patient
# at (as close to) the same instant as two separate shell-backgrounded processes allow.
#
# Note: the losing redemption attempt raises a real Postgres exception
# (COMPLIMENTARY_CODE_UNAVAILABLE, see native_sales_complimentary_redeem) rather than
# returning a JSON payload, so one of the two backgrounded psql processes below always exits
# non-zero. See the `wait`/`set +e` handling further down for why that must not be allowed to
# trip this script's own `set -e` before the result is parsed.
set -euo pipefail

DB_URL="${1:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
PSQL=(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1)
uuid() { python3 -c 'import uuid;print(uuid.uuid4())'; }

AUTH_ADMIN=$(uuid); USER_ADMIN=$(uuid); ORG=$(uuid); ADMIN_MEMBER=$(uuid)
CONTACT=$(uuid); PATIENT_AUTH=$(uuid)
CODE_HASH=$(printf 'a%.0s' $(seq 1 64))
REQUEST_KEY=$(uuid); PAYLOAD_HASH=$(printf 'b%.0s' $(seq 1 64))

cleanup() {
  "${PSQL[@]}" -v ON_ERROR_STOP=0 -c "
    SET LOCAL request.jwt.claim.role='service_role';
    DELETE FROM public.sales_household_members WHERE organization_id='${ORG}';
    DELETE FROM public.sales_membership_periods WHERE organization_id='${ORG}';
    DELETE FROM public.sales_membership_code_registry WHERE organization_id='${ORG}';
    DELETE FROM public.sales_complimentary_events WHERE organization_id='${ORG}';
    DELETE FROM public.sales_patient_identities WHERE organization_id='${ORG}';
    UPDATE public.sales_complimentary_benefits SET membership_id=NULL WHERE organization_id='${ORG}';
    DELETE FROM public.sales_memberships WHERE organization_id='${ORG}';
    DELETE FROM public.sales_complimentary_benefits WHERE organization_id='${ORG}';
    DELETE FROM public.sales_complimentary_settings WHERE organization_id='${ORG}';
    DELETE FROM public.sales_contacts WHERE organization_id='${ORG}';
    DELETE FROM public.sales_members WHERE organization_id='${ORG}';
    DELETE FROM public.sales_organizations WHERE id='${ORG}';
    DELETE FROM public.usuarios WHERE id='${USER_ADMIN}';
    DELETE FROM auth.users WHERE id IN ('${AUTH_ADMIN}','${PATIENT_AUTH}');
  " >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "Setting up one REDEMPTION_CODE complimentary benefit for a concurrent race"
"${PSQL[@]}" -c "
  SET LOCAL request.jwt.claim.role='service_role';
  INSERT INTO auth.users(id) VALUES ('${AUTH_ADMIN}');
  INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('${PATIENT_AUTH}','${CONTACT}@example.invalid',now());
  INSERT INTO public.usuarios(id,auth_id,email,nombre,apellido,rol,validado,activo)
    VALUES ('${USER_ADMIN}','${AUTH_ADMIN}','qa-concurrency-admin@example.invalid','QA','Concurrency','admin',true,true);
  INSERT INTO public.sales_organizations(id,code,name,status,approved_by,approved_at)
    VALUES ('${ORG}','qa-concurrency','QA concurrency','active','${USER_ADMIN}',now());
  INSERT INTO public.sales_members(id,organization_id,user_id,auth_id,role,status,evidence_ref,approved_by,approved_at)
    VALUES ('${ADMIN_MEMBER}','${ORG}','${USER_ADMIN}','${AUTH_ADMIN}','SUPERADMIN','active','local-concurrency','${USER_ADMIN}',now());
  SELECT public.native_sales_complimentary_configure('${ORG}','${ADMIN_MEMBER}','America/New_York',ARRAY[30,7,1],true);
  INSERT INTO public.sales_contacts(id,organization_id,owner_member_id,display_name,first_name,last_name,email,created_by,updated_by)
    VALUES ('${CONTACT}','${ORG}','${ADMIN_MEMBER}','QA Concurrency','QA','Concurrency','${CONTACT}@example.invalid','${ADMIN_MEMBER}','${ADMIN_MEMBER}');
  SELECT public.native_sales_complimentary_issue('${ORG}','${ADMIN_MEMBER}','${REQUEST_KEY}','${PAYLOAD_HASH}','ESSENTIAL',3,'Concurrency QA',
    '${CONTACT}',NULL,'REDEMPTION_CODE','${CODE_HASH}',now()-interval '1 hour',now()+interval '30 days');
" >/dev/null

OUT_A=$(mktemp); OUT_B=$(mktemp)
redeem() {
  "${PSQL[@]}" -tA -c "
    SET LOCAL request.jwt.claim.role='service_role';
    SELECT public.native_sales_complimentary_redeem('${ORG}','${PATIENT_AUTH}','${CODE_HASH}',false)::text;
  " 2>&1
}

echo "Firing two concurrent redemption attempts against the same code"
redeem > "$OUT_A" &
PID_A=$!
redeem > "$OUT_B" &
PID_B=$!
# Exactly one of these two redemption attempts is EXPECTED to lose the race: the function
# raises a real Postgres exception (COMPLIMENTARY_CODE_UNAVAILABLE) for the loser rather than
# returning a JSON payload, so its psql process exits non-zero. Under this script's own
# `set -e`, `wait` returning that non-zero status would abort the script right here -- before
# we ever get to read $OUT_A/$OUT_B and tell a clean rejection apart from a real failure.
# Temporarily disable -e around both `wait`s so we always capture both outcomes first and
# let the result-parsing below (which already distinguishes ACTIVE success from a clean
# COMPLIMENTARY_CODE_UNAVAILABLE rejection) decide whether the run actually failed.
set +e
wait "$PID_A"; EXIT_A=$?
wait "$PID_B"; EXIT_B=$?
set -e

RESULT_A=$(cat "$OUT_A"); RESULT_B=$(cat "$OUT_B")
rm -f "$OUT_A" "$OUT_B"

SUCCESSES=0; CLEAN_REJECTIONS=0
for RESULT in "$RESULT_A" "$RESULT_B"; do
  if echo "$RESULT" | grep -q '"status": *"ACTIVE"'; then
    SUCCESSES=$((SUCCESSES+1))
  elif echo "$RESULT" | grep -q 'COMPLIMENTARY_CODE_UNAVAILABLE'; then
    CLEAN_REJECTIONS=$((CLEAN_REJECTIONS+1))
  fi
done

if [ "$SUCCESSES" -ne 1 ] || [ "$CLEAN_REJECTIONS" -ne 1 ]; then
  echo "CONCURRENT_REDEMPTION_INVARIANT_VIOLATED: expected exactly one ACTIVE success and one clean COMPLIMENTARY_CODE_UNAVAILABLE rejection" >&2
  echo "attempt A (exit $EXIT_A): $RESULT_A" >&2
  echo "attempt B (exit $EXIT_B): $RESULT_B" >&2
  exit 1
fi

MEMBERSHIP_COUNT=$("${PSQL[@]}" -tA -c "SET LOCAL request.jwt.claim.role='service_role'; SELECT count(*) FROM public.sales_memberships WHERE organization_id='${ORG}';")
if [ "$MEMBERSHIP_COUNT" -ne 1 ]; then
  echo "CONCURRENT_REDEMPTION_CREATED_${MEMBERSHIP_COUNT}_MEMBERSHIPS" >&2
  exit 1
fi

echo "PASS: exactly one of two concurrent redemptions activated the code; the other was cleanly rejected; exactly one membership exists"
