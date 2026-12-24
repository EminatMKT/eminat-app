import openWorld from '../fake'
import type { Stage } from '../fake/types'
import { PATIENT } from './constants'
import type { Boundary, World } from './types'

function countWrites({ journal }: World, name: string) {
  const attempts = journal.filter((write) => write === name)
  const times = attempts.length

  return times
}

export default function openScenario(stage: Stage, { connect, db, requestInvoice }: Boundary) {
  const world = openWorld(stage)
  const issue = () => requestInvoice(...PATIENT)

  db.mockReturnValue(world.db)
  connect.mockImplementation(world.connect)
  const scenario = { ...world, count: (name: string) => countWrites(world, name), issue }

  return scenario
}

// Opens a world and plugs it into the mocks of the calling suite, which declares its own
// `vi.mock` calls and hands over the function under test. `issue` asks for the invoice as the
// patient would, and `count` says how many times a write was attempted.
