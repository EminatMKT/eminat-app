import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { INVOICE_STATE } from './constants'

const incompleteLabel = 'refuses a source with %s'
const redefinedLabel = 'notices a redefined CHECK: %s'
const unrelatedLabel = 'ignores an unrelated statement: %s'
const migrationsPath ='supabase/migrations'
const MIGRATIONS = resolve(migrationsPath)
/** Migration that defines the CHECK in force; update it when a later one redefines the CHECK. */
const SOURCE = '20261023220000_native_sales_qbo_automatic_invoice.sql'
const SQL_EXTENSION = '.sql'
const STATEMENT_END = ';'
const REMOVED = ''
const NOT_FOUND = 'CHECK on sales_qbo_invoice_jobs.state not found'
const hint = 'A migration changes the CHECK on sales_qbo_invoice_jobs.state: update this test'

const SQL_COMMENT = /--.*$/gm
const QUOTED_VALUE = /'([^']+)'/g
const CREATE_JOBS = /CREATE TABLE public\.sales_qbo_invoice_jobs \(([\s\S]*?)\n\)/
const STATE_CHECK = /^\s*state text\b[^,]*?CHECK\s*\(\s*state\s+IN\s*\(([^)]*)\)\s*\)/im
const ALTER_JOBS =
  /ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:"?public"?\.)?"?sales_qbo_invoice_jobs\b/i
const TOUCHES_STATE = /\bstate\b|\bCONSTRAINT\s+(?:IF\s+EXISTS\s+)?"?\w*state/i

const incompleteSources = [
  ['no table', ''],
  ['no CHECK', 'CREATE TABLE public.sales_qbo_invoice_jobs (\n  state text NOT NULL,\n  a int\n)'],
  [
    'no values',
    'CREATE TABLE public.sales_qbo_invoice_jobs (\n  state text CHECK (state IN ())\n)',
  ],
]

const redefinitions = [
  'ALTER TABLE public.sales_qbo_invoice_jobs DROP CONSTRAINT sales_qbo_invoice_jobs_state_check',
  "ALTER TABLE public.sales_qbo_invoice_jobs\n  ADD CONSTRAINT c CHECK (state IN ('LINKED'))",
  "alter table only sales_qbo_invoice_jobs add check (state in ('LINKED'))",
]

const unrelatedStatements = [
  "UPDATE public.sales_qbo_invoice_jobs SET state='LINKED'",
  "ALTER TABLE public.sales_qbo_invoice_jobs ADD CHECK (purpose IN ('RENEWAL'))",
  "ALTER TABLE public.sales_qbo_invoice_job_events ADD CHECK (state IN ('LINKED'))",
]

function readMigration(name: string) {
  const path = resolve(MIGRATIONS, name)
  const text = readFileSync(path).toString()
  const sql = text.replace(SQL_COMMENT, REMOVED)

  return sql
}

function quotedValues(list: string) {
  const matches = list.matchAll(QUOTED_VALUE)
  const quoted = Array.from(matches)
  const values = quoted.map((match) => match[1])

  return values
}

function allowedStates(sql: string) {
  const columns = CREATE_JOBS.exec(sql)?.[1] ?? ''
  const list = STATE_CHECK.exec(columns)?.[1] ?? ''
  const states = quotedValues(list).sort()

  if (states.length === 0) throw new Error(NOT_FOUND)

  return states
}

const changesCheck = (statement: string) =>
  ALTER_JOBS.test(statement) && TOUCHES_STATE.test(statement)

const redefinesState = (sql: string) => sql.split(STATEMENT_END).some(changesCheck)

function migrationRedefines(name: string) {
  const sql = readMigration(name)
  const redefines = redefinesState(sql)

  return redefines
}

it('allows exactly the states of the database CHECK', () => {
  const sql = readMigration(SOURCE)
  const allowed = allowedStates(sql)
  const states = Object.values(INVOICE_STATE).sort()

  expect(states).toEqual(allowed)
})

it('names each state after its value', () => {
  const names = Object.keys(INVOICE_STATE)
  const values = Object.values(INVOICE_STATE)

  expect(names).toEqual(values)
})

it('reads the CHECK from the only migration that defines it', () => {
  const names = readdirSync(MIGRATIONS).filter((name) => name.endsWith(SQL_EXTENSION))
  const redefining = names.filter(migrationRedefines)

  expect(names).toContain(SOURCE)
  expect(redefining, hint).toEqual([])
})

it.each(incompleteSources)(incompleteLabel, (_case, sql) => {
  expect(() => allowedStates(sql)).toThrow(NOT_FOUND)
})

it.each(redefinitions)(redefinedLabel, (sql) => {
  expect(redefinesState(sql)).toBe(true)
})

it.each(unrelatedStatements)(unrelatedLabel, (sql) => {
  expect(redefinesState(sql)).toBe(false)
})
