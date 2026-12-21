import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import sendPatientMailpitEmail from '.'

type FetchImpl = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

const loopbackOrigin = 'http://127.0.0.1'
const mailpitOrigin = `${loopbackOrigin}:64324`
const mailpitSendPath = '/api/v1/send'
const mailpitUrl = `${mailpitOrigin}${mailpitSendPath}`
const fetchName = 'fetch'
const methodPost = 'POST'
const denyRedirects = 'error'
const contentType = 'content-type'
const jsonType = 'application/json'
const joinSeparator = ' '

const fixtureFrom = 'clinic@example.test'
const fixtureTo = 'patient@example.test'
const fixtureSubject = 'Your appointment confirmation'
const fixtureHtml = '<p>See you soon.</p>'
const fixtureText = 'See you soon.'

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
const expectedSentResult = { status: 'SENT', providerId: successMessageId }
const unknownResult = { status: 'UNKNOWN' }
const failedResult = { status: 'FAILED' }

const successFetchImpl: FetchImpl = async () => Response.json(successReceipt)

const consoleMethods: Array<'log' | 'warn' | 'error' | 'info'> = ['log', 'warn', 'error', 'info']

function stubFetchResponse(fetchImpl: FetchImpl) {
  const fetchStub = vi.fn<typeof fetch>()

  fetchStub.mockImplementation(fetchImpl)
  vi.stubGlobal(fetchName, fetchStub)

  return fetchStub
}

async function expectSendOutcome(fetchImpl: FetchImpl, expected: Record<string, unknown>) {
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

  await run().finally(cleanup)

  const loggedText = joinLoggedEntries(spies)

  return loggedText
}

const malformedIdCase = 'returns UNKNOWN for a non-uppercase or blank receipt ID (%s)'
const malformedIdVariants: Array<[string, string | undefined]> = [
  ['lowercase id', 'abc123'],
  ['mixed-case id', 'AbC123'],
  ['empty string id', ''],
  ['missing id field', undefined],
]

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

    const fetchImpl: FetchImpl = async () => Response.json(malformedReceipt)

    await expectSendOutcome(fetchImpl, unknownResult)
  })

  it(truncatedReceiptCase, async () => {
    const response = new Response(truncatedReceiptBody)
    const fetchStub = stubFetchResponse(async () => response)
    const result = await sendPatientMailpitEmail(sendFixtureArgs)
    const request = requestFromCall(fetchStub)

    expect(fetchStub).toHaveBeenCalledOnce()
    expect(request.method).toBe(methodPost)
    expect(result).toStrictEqual(unknownResult)
  })

  it.each(definiteFailureStatuses)(definiteFailureCase, async (status, statusText) => {
    const responseInit = { status, statusText }
    const fetchImpl: FetchImpl = async () => new Response(null, responseInit)

    await expectSendOutcome(fetchImpl, failedResult)
  })

  it('returns FAILED when fetch rejects at the network level, without retrying', async () => {
    const networkErrorMessage = 'fetch failed: network unreachable'
    const networkError = new TypeError(networkErrorMessage)
    const fetchImpl: FetchImpl = async () => {
      throw networkError
    }

    await expectSendOutcome(fetchImpl, failedResult)
  })

  it('posts exactly once to the Mailpit send endpoint with the expected shape', async () => {
    const fetchStub = await expectSendOutcome(successFetchImpl, expectedSentResult)
    const request = requestFromCall(fetchStub)
    const expectedRequestShape = { url: mailpitUrl, method: methodPost, redirect: denyRedirects }

    expect(request).toMatchObject(expectedRequestShape)
    expect(request.headers.get(contentType)).toContain(jsonType)

    const payload = await request.json()
    const bodyFieldPairs = [
      [payload.From ?? payload.from, fixtureFrom],
      [payload.Subject ?? payload.subject, fixtureSubject],
      [payload.HTML ?? payload.Html ?? payload.html, fixtureHtml],
      [payload.Text ?? payload.text, fixtureText],
    ]
    const recipients = payload.To ?? payload.to
    const [to] = recipients

    expect(recipients).toHaveLength(1)
    expect(to.Email ?? to.email ?? to).toBe(fixtureTo)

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
    const timeoutAdvanceMs = 30_000

    vi.useFakeTimers()

    const neverSettles: FetchImpl = () => new Promise<Response>(() => {})
    const fetchStub = stubFetchResponse(neverSettles)
    const pending = sendPatientMailpitEmail(sendFixtureArgs)

    await vi.advanceTimersByTimeAsync(timeoutAdvanceMs)

    const result = await pending

    expect(result).toStrictEqual(unknownResult)
    expect(fetchStub).toHaveBeenCalledTimes(1)
  })

  it('does not log the recipient, html, or from address on a successful send', async () => {
    const loggedText = await captureLoggedText(async () => {
      await expectSendOutcome(successFetchImpl, expectedSentResult)
    })
    const forbiddenValues = [fixtureTo, fixtureHtml, fixtureFrom, successMessageId]

    for (const value of forbiddenValues) {
      expect(loggedText).not.toContain(value)
    }
  })

  it('does not log the response payload when the receipt is malformed', async () => {
    const malformedLogId = 'abc123'
    const malformedLogReceipt = { ID: malformedLogId }
    const fetchImpl: FetchImpl = async () => Response.json(malformedLogReceipt)

    const loggedText = await captureLoggedText(async () => {
      await expectSendOutcome(fetchImpl, unknownResult)
    })
    const forbiddenValues = [fixtureTo, fixtureHtml, malformedLogId]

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
