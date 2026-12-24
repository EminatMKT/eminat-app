import { z } from 'zod'
import {
  CONTENT_TYPE_JSON,
  FIELD_EMAIL,
  FIELD_FROM,
  FIELD_HTML,
  FIELD_RECEIPT_ID,
  FIELD_SUBJECT,
  FIELD_TEXT,
  FIELD_TO,
  HEADER_CONTENT_TYPE,
  HTTP_METHOD_POST,
  MAILPIT_SEND_PATH,
  MAX_RECEIPT_ID_LENGTH,
  REQUEST_TIMEOUT_MS,
  STATUS_FAILED,
  STATUS_SENT,
  STATUS_UNKNOWN,
} from './constants'
import type { MailpitOutcome } from './types'

const receiptIdSchema = z.string()

function fitsOutbox(rawId: string) {
  const trimmed = rawId.trim()
  // PostgreSQL length(text) counts code points in the original, untrimmed ID.
  const characters = Array.from(rawId)
  const fits = trimmed.length > 0 && characters.length <= MAX_RECEIPT_ID_LENGTH

  return fits
}

function isSendableReceiptId(candidate: unknown): candidate is string {
  const parsed = receiptIdSchema.safeParse(candidate)
  const sendable = parsed.success && fitsOutbox(parsed.data)

  return sendable
}

const buildPayload = (args) => ({
  [FIELD_FROM]: { [FIELD_EMAIL]: args.from },
  [FIELD_TO]: [{ [FIELD_EMAIL]: args.to }],
  [FIELD_SUBJECT]: args.subject,
  [FIELD_HTML]: args.html,
  [FIELD_TEXT]: args.text,
})

const buildHeaders = () => ({ [HEADER_CONTENT_TYPE]: CONTENT_TYPE_JSON })

const buildRequestInit = (payload, signal): RequestInit => ({
  method: HTTP_METHOD_POST,
  redirect: 'error',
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

function startAbortTimer(controller: AbortController, resolve: (value: MailpitOutcome) => void) {
  const onTimeout = () => {
    const unknown: MailpitOutcome = { status: STATUS_UNKNOWN }

    resolve(unknown)
    controller.abort()
  }
  const timer = setTimeout(onTimeout, REQUEST_TIMEOUT_MS)

  return timer
}

function buildTimeoutGuard() {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout>
  const promise = new Promise<MailpitOutcome>((resolve) => {
    timer = startAbortTimer(controller, resolve)
  })
  const guard = { signal: controller.signal, promise, timer }

  return guard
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

async function fetchMailpitOutcome(args, signal: AbortSignal) {
  const request = buildMailpitRequest(args, signal)
  const response = await fetch(request.url, request.init)
  const outcome = await resolveHttpOutcome(response)

  return outcome
}

const buildFailureOutcome = (): MailpitOutcome => ({ status: STATUS_FAILED })

async function runMailpitSend(args) {
  const guard = buildTimeoutGuard()
  const delivery = fetchMailpitOutcome(args, guard.signal)
  const race = Promise.race([delivery, guard.promise])
  const outcome = await race.finally(() => clearTimeout(guard.timer))

  return outcome
}

export default async function sendMailpitEmail(args): Promise<MailpitOutcome> {
  const outcome = await runMailpitSend(args).catch(buildFailureOutcome)

  return outcome
}

// Sends an email through local Mailpit's HTTP send API, racing a bounded timeout.
