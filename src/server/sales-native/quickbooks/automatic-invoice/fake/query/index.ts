import type {
  Filter,
  Ledger,
  Reply,
  Row,
  Source,
} from '@/server/sales-native/quickbooks/automatic-invoice/fake/types'

function takeFault({ faults }: Ledger, name: string) {
  const fault = faults.get(name) ?? null

  faults.delete(name)

  return fault
}

function attemptWrite(ledger: Ledger, name: string) {
  ledger.journal.push(name)
  const fault = takeFault(ledger, name)

  return fault
}

export default class FakeQuery {
  private change: Row | null = null
  private readonly filters: Filter[] = []

  constructor(private readonly source: Source) {}

  select() {
    return this
  }

  update(change: Row) {
    this.change = change

    return this
  }

  eq(column: string, value: unknown) {
    const values = [value]
    const narrowed = this.in(column, values)

    return narrowed
  }

  in(column: string, values: unknown[]) {
    const matches = (row: Row) => !(column in row) || values.includes(row[column])

    this.filters.push(matches)

    return this
  }

  async insert(): Promise<Reply> {
    const { table, ledger } = this.source
    const name = `insert:${table}`
    const error = attemptWrite(ledger, name)
    const reply = { data: null, error }

    return reply
  }

  async maybeSingle(): Promise<Reply> {
    const error = this.begin()
    const row = error ? null : this.findRow()
    const data = row && { ...Object.assign(row, this.change) }
    const reply = { data, error }

    return reply
  }

  then<Result>(resolve: (reply: Reply) => Result) {
    const settled = this.maybeSingle().then(resolve)

    return settled
  }

  private findRow() {
    const { row } = this.source
    const passes = (matches: Filter) => row !== null && matches(row)
    const match = this.filters.every(passes) ? row : null

    return match
  }

  private begin() {
    const { table, ledger } = this.source
    const updateName = `update:${this.change?.state}`
    const name = this.change ? updateName : `select:${table}`
    const attempt = this.change ? attemptWrite : takeFault
    const fault = attempt(ledger, name)

    return fault
  }
}

// Stands in for a Supabase query over a table that holds one row. The update is applied when the
// query runs, and only if the row passes every `eq` and `in` filter, so of two compare-and-set
// updates on the same state only the first one finds the row. Columns the row lacks are ignored.
