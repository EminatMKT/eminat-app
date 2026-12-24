import type { Mock } from 'vitest'
import type openWorld from '../fake'
import type { PATIENT } from './constants'

export type World = ReturnType<typeof openWorld>

export type RequestInvoice = (...patient: typeof PATIENT) => Promise<unknown>

/** What a suite brings: the mocks behind its `vi.mock` calls and the function under test. */
export type Boundary = { connect: Mock; db: Mock; requestInvoice: RequestInvoice }
