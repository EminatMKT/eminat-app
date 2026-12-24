import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import {
  CONTENT_TYPE_JSON,
  HEADER_CONTENT_TYPE,
  HTTP_METHOD_POST,
  MAILPIT_SEND_PATH,
  STATUS_FAILED,
  STATUS_SENT,
  STATUS_UNKNOWN,
} from './constants'
import sendPatientMailpitEmail from '.'

const loopbackOrigin = 'http://127.0.0.1'
const mailpitOrigin = `${loopbackOrigin}:64324`
const mailpitUrl = `${mailpitOrigin}${MAILPIT_SEND_PATH}`
const fetchName = 'fetch'
const joinSeparator = ' '

const fixtureFrom = 'clinic@example.test'
const fixtureTo = 'patient@example.test'
const fixtureSubject = 'Your appointment confirmation'
const fixtureHtml = '<p>See you soon.</p>'
const fixtureText = 'See you soon.'
const privateMessageFields = [fixtureTo, fixtureFrom, fixtureSubject, fixtureHtml, fixtureText]

const sendFixtureArgs = {
  mailpitOrigin,
  from: fixtureFrom,
  to: fixtureTo,
  subject: fixtureSubject,
  html: fixtureHtml,
  text: fixtureText,
}

const successMessageId = 'FIXTURE-MAILPIT-MESSAGE-ID'
const successReceipt = { ID: successMessageId }
const expectedSentResult = { status: STATUS_SENT, providerId: successMessageId }
const unknownResult = { status: STATUS_UNKNOWN }
const failedResult = { status: STATUS_FAILED }

const successFetchImpl = async () => Response.json(successReceipt)

const consoleMethods: Array<'log' | 'warn' | 'error' | 'info'> = ['log', 'warn', 'error', 'info']

function stubFetchResponse(fetchImpl: () => Promise<Response>) {
  const fetchStub = vi.fn<typeof fetch>()

  fetchStub.mockImplementation(fetchImpl)
  vi.stubGlobal(fetchName, fetchStub)

  return fetchStub
}

async function expectSendOutcome(
  fetchImpl: () => Promise<Response>,
  expected: Record<string, unknown>,
) {
  const fetchStub = stubFetchResponse(fetchImpl)
  const result = await sendPatientMailpitEmail(sendFixtureArgs)

  expect(result).toStrictEqual(expected)
  expect(fetchStub).toHaveBeenCalledTimes(1)

  return fetchStub
}

function requestFromCall(fetchStub: ReturnType<typeof vi.fn<typeof fetch>>) {
  const [requestInput, requestInit] = fetchStub.mock.calls[0]
  const request = new Request(requestInput, requestInit)

  return request
}

function spyOnConsole(method: (typeof consoleMethods)[number]) {
  const spy = vi.spyOn(console, method).mockImplementation(() => {})

  return spy
}

function joinLoggedEntries(spies: Array<ReturnType<typeof spyOnConsole>>) {
  const entries = spies.flatMap((spy) => spy.mock.calls).flat()
  const loggedText = entries.map((entry) => JSON.stringify(entry)).join(joinSeparator)

  return loggedText
}

async function captureLoggedText(run: () => Promise<void>) {
  const spies = consoleMethods.map(spyOnConsole)
  const cleanup = () => spies.forEach((spy) => spy.mockRestore())

  try {
    await run()
    const loggedText = joinLoggedEntries(spies)

    return loggedText
  } finally {
    cleanup()
  }
}

const malformedIdCase = 'returns UNKNOWN for a missing or blank receipt ID (%s)'
const malformedIdVariants: Array<[string, string | undefined]> = [
  ['whitespace-only id', ' \t\n'],
  ['empty string id', ''],
  ['missing id field', undefined],
]

const deadlineMs = 12_000
const headerDelayMs = 8_000
const lastMillisecond = 1
const maxReceiptLength = 240
const opaqueReceiptCase = 'preserves opaque receipt %s byte-for-byte'
const opaqueReceipts = [
  ['lowercase', 'abc123'],
  ['mixed case', 'AbC123'],
  ['padded and decomposed Unicode', '  Ab/c:e\u0301.42\t'],
  ['240 supplementary characters', '📧'.repeat(maxReceiptLength)],
]
const longestId = 'A'.repeat(maxReceiptLength)
const longestReceipt = { ID: longestId }
const longestResult = { ...expectedSentResult, providerId: longestId }
const oversizedReceiptCase = 'returns UNKNOWN for a 241-character receipt (%s)'
const oversizedReceipts = [
  ['uppercase', `${longestId}B`],
  ['would fit only after trimming', ` ${longestId}`],
] as const
const pendingMarker = 'still pending'
const privacyMarker = 'SYNTHETIC-CAPTURE-PROBE'
const privacyProbeCase = 'captures an intentional synthetic log marker before restoring the console'
const cleanupCase = 'restores all console methods when the captured operation rejects'
const stalledBodyCase = 'aborts a stalled receipt body at the original POST deadline without retry'
const cancelsDeadlineCase = 'cancels the deadline once a valid receipt is interpreted'
const longestReceiptCase = 'passes the complete 240-character uppercase receipt to the outbox'

const truncatedReceiptCase = 'returns UNKNOWN after one POST when a 2xx receipt contains truncated JSON'
const truncatedReceiptBody = '{"ID":"UNFINISHED'

const definiteFailureCase = 'returns FAILED for an HTTP %s response with a clear status code'
const definiteFailureStatuses: Array<[number, string]> = [
  [400, 'Bad Request'],
  [500, 'Internal Server Error'],
]

describe('sendPatientMailpitEmail', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('returns SENT with the uppercase provider id on a valid 200 receipt', async () => {
    await expectSendOutcome(successFetchImpl, expectedSentResult)
  })

  it.each(malformedIdVariants)(malformedIdCase, async (_label, idValue) => {
    const malformedReceipt: Record<string, string> = {}

    if (idValue !== undefined) {
      malformedReceipt.ID = idValue
    }

    const fetchImpl = async () => Response.json(malformedReceipt)

    await expectSendOutcome(fetchImpl, unknownResult)
  })

  it.each(opaqueReceipts)(opaqueReceiptCase, async (_label, ID) => {
    const receipt = { ID }
    const expected = { ...expectedSentResult, providerId: ID }

    await expectSendOutcome(async () => Response.json(receipt), expected)
  })

  it(longestReceiptCase, async () => {
    await expectSendOutcome(async () => Response.json(longestReceipt), longestResult)
  })

  it.each(oversizedReceipts)(oversizedReceiptCase, async (_label, ID) => {
    const receipt = { ID }

    await expectSendOutcome(async () => Response.json(receipt), unknownResult)
  })

  it(truncatedReceiptCase, async () => {
    const response = new Response(truncatedReceiptBody)
    const fetchStub = stubFetchResponse(async () => response)
    const result = await sendPatientMailpitEmail(sendFixtureArgs)
    const request = requestFromCall(fetchStub)

    expect(fetchStub).toHaveBeenCalledOnce()
    expect(request.method).toBe(HTTP_METHOD_POST)
    expect(result).toStrictEqual(unknownResult)
  })

  it.each(definiteFailureStatuses)(definiteFailureCase, async (status, statusText) => {
    const responseInit = { status, statusText }
    const fetchImpl = async () => new Response(null, responseInit)

    await expectSendOutcome(fetchImpl, failedResult)
  })

  it('returns FAILED when fetch rejects at the network level, without retrying', async () => {
    const networkErrorMessage = 'fetch failed: network unreachable'
    const networkError = new TypeError(networkErrorMessage)
    const fetchImpl = async () => {
      throw networkError
    }

    await expectSendOutcome(fetchImpl, failedResult)
  })

  it('posts exactly once to the Mailpit send endpoint with the expected shape', async () => {
    const fetchStub = await expectSendOutcome(successFetchImpl, expectedSentResult)
    const request = requestFromCall(fetchStub)
    const expectedRequestShape = {
      url: mailpitUrl,
      method: HTTP_METHOD_POST,
      redirect: 'error',
    }

    expect(request).toMatchObject(expectedRequestShape)
    expect(request.headers.get(HEADER_CONTENT_TYPE)).toContain(CONTENT_TYPE_JSON)

    const payload = await request.json()
    const bodyFieldPairs = [
      [payload.Subject ?? payload.subject, fixtureSubject],
      [payload.HTML ?? payload.Html ?? payload.html, fixtureHtml],
      [payload.Text ?? payload.text, fixtureText],
    ]
    const recipients = payload.To
    const [to] = recipients

    expect(recipients).toHaveLength(1)
    expect(to).toStrictEqual({ Email: fixtureTo })
    expect(payload.From).toStrictEqual({ Email: fixtureFrom })

    for (const [actual, expectedValue] of bodyFieldPairs) {
      expect(actual).toBe(expectedValue)
    }
  })

  it('attaches a bounded abort/timeout signal to the outgoing request', async () => {
    const fetchStub = await expectSendOutcome(successFetchImpl, expectedSentResult)
    const request = requestFromCall(fetchStub)

    expect(request.signal).toBeInstanceOf(AbortSignal)
    expect(request.signal.aborted).toBe(false)
  })

  it('resolves to UNKNOWN, without retrying, when the request never settles in time', async () => {
    vi.useFakeTimers()

    const neverSettles = () => new Promise<Response>(() => {})
    const fetchStub = stubFetchResponse(neverSettles)
    const pending = sendPatientMailpitEmail(sendFixtureArgs)

    await vi.advanceTimersByTimeAsync(deadlineMs - lastMillisecond)
    const request = requestFromCall(fetchStub)

    expect(await Promise.race([pending, pendingMarker])).toBe(pendingMarker)
    expect(request.signal.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(lastMillisecond)

    const result = await Promise.race([pending, pendingMarker])

    expect(result).toStrictEqual(unknownResult)
    expect(request.signal.aborted).toBe(true)
    expect(fetchStub).toHaveBeenCalledTimes(1)
  })

  it(stalledBodyCase, async () => {
    vi.useFakeTimers()
    const body = new ReadableStream<Uint8Array>()
    const response = new Response(body)
    const fetchStub = stubFetchResponse(() => new Promise<Response>(resolve => {
      setTimeout(() => resolve(response), headerDelayMs)
    }))
    const pending = sendPatientMailpitEmail(sendFixtureArgs)

    await vi.advanceTimersByTimeAsync(deadlineMs - lastMillisecond)
    const request = requestFromCall(fetchStub)

    expect(response.bodyUsed).toBe(true)
    expect(request.signal.aborted).toBe(false)
    expect(await Promise.race([pending, pendingMarker])).toBe(pendingMarker)
    await vi.advanceTimersByTimeAsync(lastMillisecond)

    const result = await Promise.race([pending, pendingMarker])
    const actual = { result, aborted: request.signal.aborted }
    const expected = { result: unknownResult, aborted: true }

    expect(actual).toStrictEqual(expected)
    expect(fetchStub).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it(cancelsDeadlineCase, async () => {
    vi.useFakeTimers()
    const fetchStub = await expectSendOutcome(successFetchImpl, expectedSentResult)
    const request = requestFromCall(fetchStub)

    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(deadlineMs)
    expect(request.signal.aborted).toBe(false)
  })

  it(privacyProbeCase, async () => {
    const previous = console.info
    const probe = { marker: privacyMarker }
    const loggedText = await captureLoggedText(async () => { console.info(probe) })

    expect(loggedText).toContain(privacyMarker)
    expect(console.info).toBe(previous)
  })

  it(cleanupCase, async () => {
    const previous = consoleMethods.map(method => console[method])
    const error = new Error(privacyMarker)
    const capture = captureLoggedText(async () => { throw error })

    await expect(capture).rejects.toBe(error)
    expect(consoleMethods.map(method => console[method])).toStrictEqual(previous)
  })

  it('does not log the recipient, html, or from address on a successful send', async () => {
    const loggedText = await captureLoggedText(async () => {
      await expectSendOutcome(successFetchImpl, expectedSentResult)
    })
    const forbiddenValues = [...privateMessageFields, successMessageId]

    for (const value of forbiddenValues) {
      expect(loggedText).not.toContain(value)
    }
  })

  it('does not log the response payload when the receipt is malformed', async () => {
    const malformedLogId = 'abc123'
    const malformedLogReceipt = { ID: [malformedLogId] }
    const fetchImpl = async () => Response.json(malformedLogReceipt)

    const loggedText = await captureLoggedText(async () => {
      await expectSendOutcome(fetchImpl, unknownResult)
    })
    const forbiddenValues = [...privateMessageFields, malformedLogId]

    for (const value of forbiddenValues) {
      expect(loggedText).not.toContain(value)
    }
  })

  it('is exported as the default export, not a named export', async () => {
    const deliveryModulePath = '.'
    const functionTypeofTag = 'function'
    const defaultExportKey = 'default'
    const namedExportKey = 'sendPatientMailpitEmail'
    const moduleNamespace: Record<string, unknown> = await import(deliveryModulePath)

    expect(typeof moduleNamespace[defaultExportKey]).toBe(functionTypeofTag)
    expect(moduleNamespace).not.toHaveProperty(namedExportKey)
  })
})
