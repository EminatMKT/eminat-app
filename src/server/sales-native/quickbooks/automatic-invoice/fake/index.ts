import { vi } from 'vitest'
import openClient from './client'
import { FINISH_INVOICE_RPC } from './constants'
import FakeQuery from './query'
import openRecords from './records'
import type {
  Customer,
  Ledger,
  Row,
  Stage,
} from './types'

const eventTable = 'sales_qbo_webhook_events'
const noEvents = { data: [], error: null }

const events = {
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  gte: vi.fn().mockReturnThis(),
  order: vi.fn().mockReturnThis(),
  limit: vi.fn(async () => noEvents),
}

function openTables(rows: Record<string, Row | null>, ledger: Ledger) {
  const from = (table: string) => {
    const source = { table, row: rows[table] ?? null, ledger }
    const query = new FakeQuery(source)

    return query
  }

  return from
}

function answerRpc(job: Row, name: string) {
  if (name === FINISH_INVOICE_RPC) job.state = 'LINKED'

  const reply = { data: [{ ...job }], error: null }

  return reply
}

function openDatabase(rows: Record<string, Row | null>, job: Row, ledger: Ledger) {
  const from = openTables(rows, ledger)
  const route = (table: string) => (table === eventTable ? events : from(table))
  const rpc = vi.fn(async (name: string) => answerRpc(job, name))
  const database = { db: { from: route, rpc }, from, rpc }

  return database
}

function openProvider(customer: Customer, stage: Stage, ledger: Ledger) {
  const client = openClient(customer, stage, ledger)
  const access = { client, realmId: '123', accessToken: 'synthetic' }
  const provider = { client, connect: vi.fn(async () => access) }

  return provider
}

export default function openWorld(stage: Stage) {
  const ledger: Ledger = { journal: [], faults: new Map() }
  const { rows, ...records } = openRecords(stage)
  const database = openDatabase(rows, records.job, ledger)
  const provider = openProvider(records.customer, stage, ledger)
  const state = { ...records, ...ledger }
  const world = { ...state, ...database, ...provider }

  return world
}

// Opens one CLAIMED job with its patient, for a customer that is bound, matched by email or
// missing in QuickBooks. `journal` lists every attempted write in order. `faults` maps a write or
// a `select:<table>` read to an error returned once. Provider replies are plain mocks, so a test
// makes one fail with `mockRejectedValueOnce`.
