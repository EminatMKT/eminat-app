// The base (origin/main) and head (HEAD) content of every doc a docsCurrent rule names, so
// match-docs can tell a real update of the doc from an incidental touch elsewhere in the file.
import {
  DOCS_CURRENT,
  HEAD,
  REF_SEPARATOR,
  RULES,
} from '../core/constants'
import ask from './ask'
import { ORIGIN_MAIN, SHOW } from './constants'

type Ref = { ref: string; doc: string; root: string }

const hasDoc = (doc: string | undefined): doc is string => Boolean(doc)

const docsCurrentRules = RULES.rules.filter((rule) => rule.kind === DOCS_CURRENT)
const ruleDocs = docsCurrentRules.map((rule) => rule.doc)
const knownDocs = ruleDocs.filter(hasDoc)
const uniqueDocs = new Set(knownDocs)
const docs = [...uniqueDocs]

const at = (target: Ref): string | null => {
  const { ref, doc, root } = target
  const spec = `${ref}${REF_SEPARATOR}${doc}`
  const words = [SHOW, spec]
  const content = ask(words, root)

  return content
}

const versionsOf = (doc: string, root: string) => {
  const baseRef: Ref = { ref: ORIGIN_MAIN, doc, root }
  const headRef: Ref = { ref: HEAD, doc, root }
  const base = at(baseRef)
  const head = at(headRef)
  const versions = { base, head }

  return versions
}

const entryOf = (doc: string, root: string) => {
  const versions = versionsOf(doc, root)
  const entry: [string, typeof versions] = [doc, versions]

  return entry
}

export default function docContent(root: string) {
  const entries = docs.map((doc) => entryOf(doc, root))
  const content = Object.fromEntries(entries)

  return content
}
