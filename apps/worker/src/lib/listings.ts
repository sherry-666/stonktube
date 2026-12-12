import { Stock, Video, deletePricesForStock, rebuildStats } from '@stonktube/db'
import pino from 'pino'

const log = pino({ level: process.env.LOG_LEVEL ?? 'info' })

/**
 * Private companies that have since listed. Before the IPO creators' calls were
 * stored on a private record with no prices; after it, analysis auto-created the
 * listed ticker from Yahoo. Each pair is merged into the listed record so one
 * page shows the real price line with every call, pre-IPO ones included.
 */
export interface Listing {
  /** The private record (no prices). */
  from: string
  /** The listed record, created from Yahoo. */
  to: string
  /** The listed record's name must match, so a reused symbol is never merged into. */
  expect: RegExp
  /** Display name to keep (Yahoo's share-class name is too long for the page). */
  name?: string
}

export const LISTINGS: Listing[] = [
  // Anthropic listed on Nasdaq as ANT on 2026-11-19.
  { from: 'ANTH', to: 'ANT', expect: /^Anthropic\b/, name: 'Anthropic' },
]

/** Idempotent: a pair already merged (no private record left) is skipped. Returns merged listed tickers. */
export async function mergeListedPrivates(listings: Listing[] = LISTINGS): Promise<string[]> {
  const merged: string[] = []
  for (const l of listings) {
    const priv = await Stock.findOne({ ticker: l.from, isPrivate: true }).lean()
    if (!priv) continue
    const pub = await Stock.findOne({ ticker: l.to, isPrivate: false }).lean()
    if (!pub) continue
    if (!l.expect.test(pub.name)) {
      log.warn({ from: l.from, to: l.to, name: pub.name }, 'Listed stock name does not match — not merging')
      continue
    }

    const videos = await Video.find({ 'mentions.stockId': priv._id }, { mentions: 1 }).lean()
    let moved = 0
    let dropped = 0
    for (const video of videos) {
      const alreadyOnPub = video.mentions.some((m) => m.stockId.equals(pub._id))
      if (alreadyOnPub) {
        await Video.updateOne({ _id: video._id }, { $pull: { mentions: { stockId: priv._id } } })
        dropped++
      } else {
        await Video.updateOne(
          { _id: video._id, 'mentions.stockId': priv._id },
          {
            $set: { 'mentions.$.stockId': pub._id, 'mentions.$.ticker': pub.ticker },
            // Re-derived from the listed prices by rebuildStats; none before the IPO.
            $unset: { 'mentions.$.priceAtMention': '' },
          },
        )
        moved++
      }
    }

    const privTranslations = priv.translations
    await Stock.updateOne(
      { _id: pub._id },
      {
        $addToSet: { aliases: { $each: [priv.ticker, ...priv.aliases] } },
        ...(l.name ? { $set: { name: l.name, ...(privTranslations ? { translations: privTranslations } : {}) } } : {}),
        ...(l.name && !privTranslations ? { $unset: { translations: '' } } : {}),
      },
    )
    await deletePricesForStock(priv._id)
    await Stock.deleteOne({ _id: priv._id })
    await rebuildStats(pub._id.toString())

    log.info({ from: l.from, to: l.to, moved, dropped }, 'Merged private record into its listed stock')
    merged.push(l.to)
  }
  return merged
}
