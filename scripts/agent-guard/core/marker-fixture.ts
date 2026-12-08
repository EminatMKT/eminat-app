// Test-only AGENTS.md marker content for a CaseRow, mimicking what the real adapter's
// doc-content.ts reads from git: a "Reviewed current through" value for base and head.
import type { CaseRow, Context } from './types'

const DOC = 'AGENTS.md'
const DEFAULT_MARKER = 'same-sha'
const MARKER_LABEL = 'Reviewed current through:'

const marker = (value: string): string => `${MARKER_LABEL}** \`${value}\``

export default function docContentOf(row: CaseRow): Context['docContent'] {
  const base = row.markerBase ?? DEFAULT_MARKER
  const head = row.markerHead ?? DEFAULT_MARKER
  const versions = { base: marker(base), head: marker(head) }
  const content = { [DOC]: versions }

  return content
}
