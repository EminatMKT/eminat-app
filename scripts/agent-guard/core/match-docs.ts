// Whether a push changes an area its doc (AGENTS.md) describes while the doc's own "Reviewed
// current through" marker stays the same between origin/main and HEAD — not just whether the
// doc was touched. A rehearsal or an unreadable marker (no checkout yet) is let through.
import calls from './calls'
import { MARKER_PATTERN, PUSH } from './constants'
import flagName from './flag-name'
import globHit from './glob-hit'
import parseGit from './parse-git'
import type {
  Command,
  Context,
  DocVersions,
  Rule,
} from './types'

const rehearsal = (args: string[], { exceptFlags }: Rule): boolean =>
  args.some((arg) => {
    const flag = flagName(arg)
    const isExempt = exceptFlags.includes(flag)

    return isExempt
  })

const markerOf = (content: string | null): string | null => {
  const match = content ? content.match(MARKER_PATTERN) : null
  const value = match ? match[1] : null

  return value
}

const unchanged = (versions: DocVersions | undefined): boolean => {
  const base = markerOf(versions?.base ?? null)
  const head = markerOf(versions?.head ?? null)
  const known = base !== null && head !== null
  const same = known && base === head

  return same
}

const stale = ({ changed, docContent }: Context, { areas, doc }: Rule): boolean => {
  const documented = (file: string): boolean => areas.some((area) => globHit(area, file))
  const versions = doc ? docContent[doc] : undefined
  const touchesArea = changed.some(documented)
  const markerUnchanged = unchanged(versions)
  const isStale = touchesArea && markerUnchanged

  return isStale
}

/** Whether a push changes a documented area without bumping the doc's marker. */
export default function matchDocs(command: Command, rule: Rule, context: Context): boolean {
  if (!calls(command, rule)) return false

  const { sub, args } = parseGit(command.words)
  const isPush = sub === PUSH
  const exempt = rehearsal(args, rule)
  const matches = isPush && !exempt && stale(context, rule)

  return matches
}
