import {
  CONTENT_TYPE_JSON,
  FIELD_FROM,
  FIELD_HTML,
  FIELD_RECEIPT_ID,
  FIELD_SUBJECT,
  FIELD_TEXT,
  FIELD_TO,
  HEADER_CONTENT_TYPE,
  HTTP_METHOD_POST,
  MAILPIT_SEND_PATH,
  REDIRECT_POLICY,
  REQUEST_TIMEOUT_MS,
  STATUS_FAILED,
  STATUS_SENT,
  STATUS_UNKNOWN,
} from './constants'
import type { MailpitOutcome } from './types'

function isSendableReceiptId(candidate: unknown): candidate is string {
  const trimmed = typeof candidate === 'string' ? candidate.trim() : ''
  const sendable = trimmed !== '' && trimmed === trimmed.toUpperCase()

  return sendable
}

const buildPayload = (args) => ({
  [FIELD_FROM]: args.from,
  [FIELD_TO]: [args.to],
  [FIELD_SUBJECT]: args.subject,
  [FIELD_HTML]: args.html,
  [FIELD_TEXT]: args.text,
})

const buildHeaders = () => ({ [HEADER_CONTENT_TYPE]: CONTENT_TYPE_JSON })

const buildRequestInit = (payload, signal) => ({
  method: HTTP_METHOD_POST,
  redirect: REDIRECT_POLICY,
  headers: buildHeaders(),
  body: JSON.stringify(payload),
  signal,
})

const buildSendUrl = (origin) => `${origin}${MAILPIT_SEND_PATH}`

function buildMailpitRequest(args, signal) {
  const payload = buildPayload(args)
  const init = buildRequestInit(payload, signal)
  const url = buildSendUrl(args.mailpitOrigin)
  const request = { url, init }

  return request
}

function startAbortTimer(controller, resolve) {
  const onTimeout = () => resolve(controller)
  const timer = setTimeout(onTimeout, REQUEST_TIMEOUT_MS)

  return timer
}

function buildTimeoutGuard() {
  const controller = new AbortController()
  let timer
  const promise = new Promise((resolve) => {
    timer = startAbortTimer(controller, resolve)
  })
  const guard = { signal: controller.signal, promise, timer }

  return guard
}

function abortAndSignalTimeout(controller) {
  controller.abort()

  return controller
}

async function fetchMailpitResponse(args) {
  const guard = buildTimeoutGuard()
  const request = buildMailpitRequest(args, guard.signal)
  const fetchPromise = fetch(request.url, request.init)
  const timeoutPromise = guard.promise.then(abortAndSignalTimeout)
  const racePromise = Promise.race([fetchPromise, timeoutPromise])
  const outcome = await racePromise.finally(() => clearTimeout(guard.timer))

  return outcome
}

function isTimeoutMarker(raceResult) {
  const isController = raceResult instanceof AbortController

  return isController
}

function buildReceiptOutcome(candidate: unknown) {
  const sendable = isSendableReceiptId(candidate)
  let outcome: MailpitOutcome = { status: STATUS_UNKNOWN }

  if (sendable) {
    outcome = { status: STATUS_SENT, providerId: candidate }
  }

  return outcome
}

async function interpretSuccessfulResponse(response) {
  const payload = await response.json()
  const candidate = payload[FIELD_RECEIPT_ID]
  const outcome = buildReceiptOutcome(candidate)

  return outcome
}

async function resolveHttpOutcome(response) {
  const unknown: MailpitOutcome = { status: STATUS_UNKNOWN }
  const outcome = response.ok
    ? await interpretSuccessfulResponse(response).catch(() => unknown)
    : buildFailureOutcome()

  return outcome
}

async function interpretFetchOutcome(raceResult) {
  const isTimeout = isTimeoutMarker(raceResult)
  let outcome: MailpitOutcome = { status: STATUS_UNKNOWN }

  if (!isTimeout) {
    outcome = await resolveHttpOutcome(raceResult)
  }

  return outcome
}

const buildFailureOutcome = (): MailpitOutcome => ({ status: STATUS_FAILED })

async function runMailpitSend(args) {
  const outcome = await interpretFetchOutcome(await fetchMailpitResponse(args))

  return outcome
}

export default async function sendMailpitEmail(args): Promise<MailpitOutcome> {
  const outcome = await runMailpitSend(args).catch(buildFailureOutcome)

  return outcome
}

// Sends an email through local Mailpit's HTTP send API, racing a bounded timeout.
