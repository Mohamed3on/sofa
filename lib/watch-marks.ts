// A watch mark the TV made, recorded in one place (#39): which films or episodes it covers, written to Trakt, then to
// the kept history at once (so the app's next history has it, before the next read of Trakt), and queued for the
// owner's browser to log on Letterboxd (lib/letterboxd-log.ts). Marking watched or rating, the watchlist and a finished
// play all go through here; nothing is kept when Trakt refuses, so the TV can try again.
import { editHistory } from './history.js'
import { noteMark } from './letterboxd-log.js'
import { episodeTitle, tmdbEpisodes, tmdbTitle } from './tmdb.js'
import * as trakt from './trakt.js'

export type TraktWrites = Pick<typeof trakt, 'mark' | 'logPlay' | 'setWatchlist'>
export type Recorded = 'ok' | 'off' | 'error'

interface Sources {
  trakt: TraktWrites
  /** A show's seasons and its aired episodes; null when TMDB doesn't know it. */
  show(id: string): Promise<{ seasons: number[]; episodes: { season: number; episode: number }[] } | null>
  /** A film's or show's runtime in minutes, for the Watchlist row's order. */
  runtime(title: string): Promise<number | undefined>
}

/** Trakt itself, and TMDB for a show's episodes and a title's runtime. */
const real: Sources = {
  trakt,
  async show(id) {
    const show = await tmdbTitle('tv', id)
    return show && { seasons: show.seasons, episodes: await tmdbEpisodes(id, show.seasons) }
  },
  runtime: async (title) => (await tmdbTitle(title.startsWith('tv:') ? 'tv' : 'movie', title.split(':')[1]))?.runtime,
}

/** A film or one episode, which a finished play is kept as. */
const ONE = /^(?:movie:\d+|tv:\d+:s\d+e\d+)$/

export function watchMarks(src: Sources = real) {
  return {
    /**
     * [title] (trakt.MARKABLE) marked watched or not, rated 1–10 or its rating cleared. A season or show covers its aired
     * episodes (specials only when the season is asked for).
     */
    async mark(title: string, { watched, rating }: { watched?: boolean; rating?: number | null }): Promise<Recorded> {
      const [, kind, id, season, episode] = title.match(trakt.MARKABLE)!
      const show = kind === 'tv' && !episode && watched !== undefined ? await src.show(id) : null
      const covered = show
        ? show.episodes.filter((e) => (season ? e.season === +season : e.season > 0)).map((e) => episodeTitle(`tv:${id}`, e.season, e.episode))
        : [title]
      const result = await src.trakt.mark(title, { watched, rating }, season ? [] : show?.seasons)
      if (result !== 'ok') return result
      await editHistory({ title, covered, watched, rating })
      await noteMark(title, { watched, rating })
      return 'ok'
    },

    /** A play the TV finished, at [at] (epoch ms). */
    async played(title: string, at: number): Promise<Recorded> {
      const result = await src.trakt.logPlay(title, at)
      if (result !== 'ok') return result
      if (ONE.test(title)) await editHistory({ title, covered: [title], watched: true })
      await noteMark(title, { watched: true, at })
      return 'ok'
    },

    /** A film or show (movie:N, tv:N) on the watchlist or off it; off Letterboxd's too, when it is there. */
    async watchlist(title: string, on: boolean): Promise<Recorded> {
      const result = await src.trakt.setWatchlist(title, on)
      if (result !== 'ok') return result
      const runtime = on ? await src.runtime(title) : 0
      const h = await editHistory({ title, on, ...(runtime && { runtime }) })
      if (!on && h?.lbw?.includes(title)) await noteMark(title, { watchlist: false })
      return 'ok'
    },
  }
}

export const watch = watchMarks()
