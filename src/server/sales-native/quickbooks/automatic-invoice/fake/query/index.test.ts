import { expect, it } from 'vitest'
import FakeQuery from '@/server/sales-native/quickbooks/automatic-invoice/fake/query'
import type { Ledger } from '@/server/sales-native/quickbooks/automatic-invoice/fake/types'

const matchLabel = 'updates the row when the state filter matches'
const missLabel = 'returns no row and changes nothing when the state filter misses'
const awaitLabel = 'runs an update that is awaited without asking for the row'
const faultLabel = 'returns a planned fault without changing the row'
const recoverLabel = 'returns a planned fault only once'
const fault = { message: 'offline' }
const insertLabel = 'journals an insert and leaves reads out of the journal'
const table = 'jobs'
const column = 'state'
const claimed = 'CLAIMED'
const linked = 'LINKED'
const change = { state: linked }
const updateName = 'update:LINKED'
const others = [linked, 'PRECHECKING']
const updatedReply = { data: { id: 'one', state: linked }, error: null }
const emptyReply = { data: null, error: null }
const faultReply = { data: null, error: fault }

function openRow() {
  const ledger: Ledger = { journal: [], faults: new Map() }
  const row = { id: 'one', state: claimed }
  const source = { table, row, ledger }
  const open = () => new FakeQuery(source)
  const opened = { ledger, open, row }

  return opened
}

it(matchLabel, async () => {
  const { ledger, open, row } = openRow()
  const reply = await open().update(change).eq(column, claimed).select().maybeSingle()

  expect(reply).toEqual(updatedReply)
  expect(row.state).toBe(linked)
  expect(ledger.journal).toEqual([updateName])
})

it(missLabel, async () => {
  const { ledger, open, row } = openRow()
  const reply = await open().update(change).in(column, others).select().maybeSingle()

  expect(reply).toEqual(emptyReply)
  expect(row.state).toBe(claimed)
  expect(ledger.journal).toEqual([updateName])
})

it(awaitLabel, async () => {
  const { open, row } = openRow()
  const reply = await open().update(change).eq(column, claimed)

  expect(reply.error).toBeNull()
  expect(row.state).toBe(linked)
})

it(faultLabel, async () => {
  const { ledger, open, row } = openRow()

  ledger.faults.set(updateName, fault)
  const refused = await open().update(change).maybeSingle()

  expect(refused).toEqual(faultReply)
  expect(row.state).toBe(claimed)
})

it(recoverLabel, async () => {
  const { ledger, open, row } = openRow()

  ledger.faults.set(updateName, fault)
  await open().update(change).maybeSingle()
  const accepted = await open().update(change).maybeSingle()

  expect(accepted.error).toBeNull()
  expect(row.state).toBe(linked)
})

it(insertLabel, async () => {
  const { ledger, open } = openRow()

  await open().select().maybeSingle()
  const reply = await open().insert()

  expect(reply).toEqual(emptyReply)
  expect(ledger.journal).toEqual(['insert:jobs'])
})
