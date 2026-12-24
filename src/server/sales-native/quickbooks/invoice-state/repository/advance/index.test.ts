import {
  afterEach,
  beforeEach,
  expect,
  it,
  vi,
} from 'vitest'
import { supabaseAdmin } from '@/shared/db/supabaseAdmin'
import FakeQuery from '@/server/sales-native/quickbooks/automatic-invoice/fake/query'
import { INVOICE_STATE } from '@/server/sales-native/quickbooks/invoice-state/constants'
import advanceJob from './index'

const boundary = vi.hoisted(() => ({ db: vi.fn(), path: '@/shared/db/supabaseAdmin' }))

vi.mock(boundary.path, () => ({ supabaseAdmin: boundary.db }))

const wonLabel = 'moves the job to the next state, stamps it and returns true'
const queryLabel = 'updates the jobs table and asks only for the id'
const stateLabel = 'returns false and changes nothing when the job is already %s'
const otherLabel = 'returns false and changes nothing for the id of another job'
const refusedLabel = 'returns false when the update reports an error'
const errorRowLabel = 'returns false when an error comes back together with a row'
const onceLabel = 'lets only one of two simultaneous calls win'
const table = 'sales_qbo_invoice_jobs'
const jobId = 'job'
const otherId = 'other-job'
const idColumn = 'id'
const selectMethod = 'select'
const replyMethod = 'maybeSingle'
const instant = '2026-12-24T15:30:45.123Z'
const created = '2026-10-23T23:57:21.000Z'
const lock = 'update:PRECHECKING'
const failure = { message: 'offline' }
const step = { from: INVOICE_STATE.CLAIMED, to: INVOICE_STATE.PRECHECKING }
const original = { id: jobId, state: 'CLAIMED', updated_at: created }
const advanced = { id: jobId, state: 'PRECHECKING', updated_at: instant }
const takenStates = ['PRECHECKING', 'LINKED', 'NEEDS_REVIEW']

function openSource() {
  const faults = new Map<string, typeof failure>()
  const ledger = { journal: Array.of<string>(), faults }
  const row = { ...original }
  const source = { table, row, ledger }

  return source
}

function connect(query: FakeQuery) {
  const from = vi.fn(() => query)
  const client = { from }

  boundary.db.mockReturnValue(client)
  const connection = { db: supabaseAdmin(), from }

  return connection
}

function openJob() {
  const source = openSource()
  const query = new FakeQuery(source)
  const connection = connect(query)
  const opened = { ...source, ...connection, query }

  return opened
}

beforeEach(() => {
  vi.setSystemTime(instant)
})

afterEach(() => {
  vi.useRealTimers()
})

it(wonLabel, async () => {
  const { db, row } = openJob()
  const won = await advanceJob(db, jobId, step)

  expect(won).toBe(true)
  expect(row).toEqual(advanced)
})

it(queryLabel, async () => {
  const { db, from, query } = openJob()
  const select = vi.spyOn(query, selectMethod)

  await advanceJob(db, jobId, step)

  expect(from).toHaveBeenCalledTimes(1)
  expect(from).toHaveBeenCalledWith(table)
  expect(select).toHaveBeenCalledWith(idColumn)
})

it.each(takenStates)(stateLabel, async (state) => {
  const { db, row } = openJob()
  const untouched = { ...original, state }

  row.state = state
  const won = await advanceJob(db, jobId, step)

  expect(won).toBe(false)
  expect(row).toEqual(untouched)
})

it(otherLabel, async () => {
  const { db, row } = openJob()
  const won = await advanceJob(db, otherId, step)

  expect(won).toBe(false)
  expect(row).toEqual(original)
})

it(refusedLabel, async () => {
  const { db, ledger, row } = openJob()

  ledger.faults.set(lock, failure)
  const won = await advanceJob(db, jobId, step)

  expect(won).toBe(false)
  expect(row).toEqual(original)
})

it(errorRowLabel, async () => {
  const { db, query, row } = openJob()
  const reply = { data: row, error: failure }
  const answer = vi.spyOn(query, replyMethod)

  answer.mockResolvedValueOnce(reply)
  const won = await advanceJob(db, jobId, step)

  expect(won).toBe(false)
})

it(onceLabel, async () => {
  const { db, from, ledger, row } = openJob()
  const source = { table, row, ledger }
  const open = () => new FakeQuery(source)

  from.mockImplementation(open)
  const first = advanceJob(db, jobId, step)
  const second = advanceJob(db, jobId, step)
  const attempts = [first, second]
  const results = await Promise.all(attempts)

  expect(results).toEqual([true, false])
  expect(row).toEqual(advanced)
})
