// The channel lineup (#35): what the playlist, the app's channel list and the quality probe all list, built in one
// order. The curated channels (provider A's, with the on-demand entries for the playlist), then provider B's feeds as
// spares in their families, then the 🏆 competition groups in front: by name and category, and for 24/7 channels by
// the matches the guide has coming up on them. That guide is built from the bare curated channels (curatedGuide), so
// it comes before the groups that depend on it, and it is read once the fixtures are in: a first start waits for them,
// or its re-runs and competitions are worked out without them.
import { fetchCuratedChannels, withBackupFeeds, withCompetitionGroups, type Channel } from './curation.js'
import { guideUpcoming } from './app-feed.js'
import { fixturesReady } from './fixtures.js'
import { backupConfigFromEnv, configFromEnv, type BackupConfig, type XtreamConfig } from './provider.js'

/** Where a lineup comes from. */
export interface LineupSources {
  /** The curated channels. */
  curated: () => Promise<Channel[]>
  /** Provider B, whose feeds join as spares; none without one. */
  backup?: BackupConfig
  /** Each guide channel's coming competitions (guideUpcoming); an empty map groups by name and category only. */
  upcoming: () => Promise<Map<string, Map<string, number>>>
}

/**
 * The provider's sources: with the on-demand entries when [vod] (the playlist), B's spares when [spares], and the
 * guide's coming matches when [guide] (the probe, which only wants the order, does without it).
 */
export function providerSources(cfg: XtreamConfig = configFromEnv(), { vod = true, spares = true, guide = true } = {}): LineupSources {
  return {
    curated: () => fetchCuratedChannels(cfg, vod),
    backup: spares ? backupConfigFromEnv() : undefined,
    upcoming: async () => (guide ? (await fixturesReady(), guideUpcoming()) : new Map()),
  }
}

export interface Lineup {
  /** What is listed: the 🏆 groups first, then the curated channels with B's spares; abroad channels only in 🏆 groups. */
  channels: Channel[]
  /** The curated channels it was built from (A's alone). */
  curated: Channel[]
}

export async function lineup(sources: LineupSources = providerSources()): Promise<Lineup> {
  const [curated, upcoming] = await Promise.all([sources.curated(), sources.upcoming()])
  return { channels: withCompetitionGroups(await withBackupFeeds(curated, sources.backup), upcoming), curated }
}
