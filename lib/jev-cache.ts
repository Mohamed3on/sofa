// Jev's answers to the questions guide builds meet, kept on disk by key. A build asks nothing and never waits: it takes
// the answers there are and notes the questions it lacks, which go to Jev together just after it (the build is one
// synchronous pass, so a timer of 0 fires once it is done), for the next build. One run at a time; a run that fails
// leaves its questions to be noted again by a later build. The oldest answers go past [keep].
import { jsonFile } from './fs.js'
import { askJev, type JevAnswer, type JevQuestion } from './jev.js'

export interface JevCache<Q, A> {
  /** The answers as kept, by key. */
  read(): Record<string, A>
  /** [key] has no answer yet: [q] goes to Jev after this build. */
  note(key: string, q: Q): void
  /** Bumped whenever answers are added, so work cached per build is redone. */
  readonly version: number
}

export function jevCache<Q, A>(opts: {
  name: string
  file: () => string
  /** The state every question is asked against. */
  state: string
  question: (q: Q) => JevQuestion
  /** What is kept of an answer; undefined keeps nothing (the question comes back with a later build). */
  answer: (a: JevAnswer) => A | undefined
  batch?: number
  keep?: number
}): JevCache<Q, A> {
  const answers = jsonFile<Record<string, A>>(opts.file, () => ({}))
  const unjudged = new Map<string, Q>()
  let judging: Promise<void> | undefined
  let due = false
  let version = 0

  const judge = () => {
    due = false
    if (judging || !unjudged.size) return
    const items = [...unjudged]
    unjudged.clear()
    judging = askJev(opts.state, Object.fromEntries(items.map(([, q], i) => [`q${i}`, opts.question(q)])), opts.batch)
      .then(async (got) => {
        await answers.update((cur) => {
          const all = { ...cur }
          items.forEach(([k], i) => {
            const a = got[`q${i}`] && opts.answer(got[`q${i}`])
            if (a !== undefined) all[k] = a
          })
          const keys = Object.keys(all)
          for (const k of keys.slice(0, Math.max(0, keys.length - (opts.keep ?? 20_000)))) delete all[k] // oldest first
          return all
        })
        version++
      })
      .catch((e) => console.warn(`${opts.name} judge: ${e instanceof Error ? e.message : e}`))
      .finally(() => {
        judging = undefined
        if (unjudged.size) schedule() // noted while this run was out
      })
  }
  const schedule = () => {
    if (due || process.env.NODE_ENV === 'test') return
    due = true
    setTimeout(judge, 0)
  }

  return {
    read: () => answers.read(),
    note(key, q) {
      unjudged.set(key, q)
      schedule()
    },
    get version() { return version },
  }
}
