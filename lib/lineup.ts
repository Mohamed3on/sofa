// The channel lineup (#35): what the playlist, the app's channel list and the quality probe all list, built in one
// order. The curated channels (provider A's live ones, then the on-demand entries for the playlist), then provider B's feeds as
// spares in their families, then the 🏆 competition groups in front: by name and category, and for 24/7 channels by
// the matches the guide has coming up on them. That guide is built from the bare curated channels (curatedGuide), so
// it comes before the groups that depend on it, and it is read once the fixtures are in: a first start waits for them,
// or its re-runs and competitions are worked out without them.
import { fetchCuratedChannels, withBackupFeeds, withCompetitionGroups, type Channel } from './curation.js'
import { guideUpcoming } from './app-feed.js'
import { backupConfigFromEnv, configFromEnv, type BackupConfig, type XtreamConfig } from './provider.js'
import { vodChannels } from './vod.js'

/** Where a lineup comes from. */
export interface LineupSources {
  /** The curated live channels. */
  curated: () => Promise<Channel[]>
  /** The on-demand entries (UFC replays, 4K films), after the live channels: the playlist's; none in the app's list. */
  vod?: () => Promise<Channel[]>
  /** Provider B, whose feeds join as spares; none without one. */
  backup?: BackupConfig
  /** Each guide channel's coming competitions (guideUpcoming); an empty map groups by name and category only. */
  upcoming: () => Promise<Map<string, Map<string, number>>>
}

/** The provider's live channels, B's spares and the guide's coming matches: the app's channel list. */
export function providerSources(cfg: XtreamConfig = configFromEnv()): LineupSources {
  return { curated: () => fetchCuratedChannels(cfg), backup: backupConfigFromEnv(), upcoming: guideUpcoming }
}

/** [providerSources] with the on-demand entries: the playlist. */
export const playlistSources = (cfg: XtreamConfig = configFromEnv()): LineupSources =>
  ({ ...providerSources(cfg), vod: () => vodChannels(cfg).catch(() => []) })

export interface Lineup {
  /** What is listed: the 🏆 groups first, then the curated channels with B's spares; abroad channels only in 🏆 groups. */
  channels: Channel[]
  /** The curated channels it was built from (A's alone, with the on-demand entries when it has them). */
  curated: Channel[]
}

export async function lineup(sources: LineupSources = providerSources()): Promise<Lineup> {
  const [live, vod, upcoming] = await Promise.all([sources.curated(), sources.vod?.() ?? [], sources.upcoming()])
  const curated = [...live, ...vod]
  return { channels: withCompetitionGroups(await withBackupFeeds(curated, sources.backup), upcoming), curated }
}
