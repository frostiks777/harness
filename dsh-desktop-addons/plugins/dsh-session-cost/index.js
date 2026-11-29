/**
 * Host half of the Session Spend bundle.
 *
 * The browser needs one number that is expensive to derive from the durable
 * log, so the fold lives here and only the finished view crosses to the Client.
 * Prices are DeepSeek's published API rates (https://api-docs.deepseek.com/quick_start/pricing/,
 * read 2026-10-28). They are constants rather than plugin config on purpose:
 * this bundle carries no dependency that could build a Config schema, and the
 * fold must stay a pure synchronous function of the session log.
 *
 * Peak windows are 01:00-04:00 and 06:00-10:00 UTC, Monday through Friday.
 * Chinese public holidays are not modelled, so a request inside a holiday peak
 * window is priced at the peak rate — the estimate errs high there.
 */

/** Off-peak and peak USD per 1M tokens, in that order: [off-peak, peak]. */
const PRICES = {
  'deepseek-flash': { hit: [0.003, 0.006], miss: [0.15, 0.3], out: [0.6, 1.2] },
  'deepseek-v4-flash': { hit: [0.003, 0.006], miss: [0.15, 0.3], out: [0.6, 1.2] },
  'deepseek-v4-flash-vision-exp': { hit: [0.003, 0.006], miss: [0.15, 0.3], out: [0.6, 1.2] },
  'deepseek-v4-pro': { hit: [0.022, 0.044], miss: [0.66, 1.32], out: [1.98, 3.96] },
}

/** Unknown routes fall back to Flash pricing; the pill is labelled as an estimate anyway. */
const FALLBACK = PRICES['deepseek-flash']

const ZERO_TOTALS = {
  requests: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  inputCostUsd: 0,
  outputCostUsd: 0,
  cacheReadCostUsd: 0,
  cacheWriteCostUsd: 0,
}

/**
 * A schema-less projection schema: the registry only calls `parse`, and both
 * halves are always produced by this file, so a validating schema would buy
 * nothing but a dependency.
 */
const passThroughSchema = { parse: (value) => value }

function priceRow(model) {
  if (typeof model !== 'string') return FALLBACK
  const id = model.toLowerCase()
  if (PRICES[id] !== undefined) return PRICES[id]
  if (id.includes('v4-pro')) return PRICES['deepseek-v4-pro']
  if (id.includes('flash')) return PRICES['deepseek-flash']
  return FALLBACK
}

function isPeak(time) {
  const date = new Date(time)
  const day = date.getUTCDay()
  if (day === 0 || day === 6) return false
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes()
  return (minutes >= 60 && minutes < 240) || (minutes >= 360 && minutes < 600)
}

function priceUsage(model, time, buckets) {
  const row = priceRow(model)
  const peak = isPeak(time) ? 1 : 0
  const perMillion = 1 / 1_000_000
  return {
    inputCostUsd: buckets.inputTokens * perMillion * row.miss[peak],
    outputCostUsd: buckets.outputTokens * perMillion * row.out[peak],
    cacheReadCostUsd: buckets.cacheReadTokens * perMillion * row.hit[peak],
    // DeepSeek bills cache writes at the cache-miss input rate.
    cacheWriteCostUsd: buckets.cacheWriteTokens * perMillion * row.miss[peak],
  }
}

function bucketsOf(usage) {
  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    cacheReadTokens: usage.cacheReadTokens ?? 0,
    cacheWriteTokens: usage.cacheWriteTokens ?? 0,
  }
}

function sameBuckets(left, right) {
  return left.inputTokens === right.inputTokens
    && left.outputTokens === right.outputTokens
    && left.cacheReadTokens === right.cacheReadTokens
    && left.cacheWriteTokens === right.cacheWriteTokens
}

/** The last provider usage sample carried by an assistant settlement. */
function usageOf(event) {
  if (event.type === 'assistant/message' && event.data.usage !== undefined) {
    return event.data.usage
  }
  if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') {
    return undefined
  }
  const stream = event.data.stream
  if (!Array.isArray(stream)) return undefined
  for (let index = stream.length - 1; index >= 0; index -= 1) {
    const record = stream[index]
    if (record !== null && typeof record === 'object'
      && record.type === 'chunk' && record.chunk?.type === 'usage') {
      return record.chunk.usage
    }
  }
  return undefined
}

function viewOf(totals) {
  return {
    costUsd: round9(totals.inputCostUsd + totals.outputCostUsd
      + totals.cacheReadCostUsd + totals.cacheWriteCostUsd),
    requests: totals.requests,
    inputTokens: totals.inputTokens,
    outputTokens: totals.outputTokens,
    cacheReadTokens: totals.cacheReadTokens,
    cacheWriteTokens: totals.cacheWriteTokens,
    inputCostUsd: round9(totals.inputCostUsd),
    outputCostUsd: round9(totals.outputCostUsd),
    cacheReadCostUsd: round9(totals.cacheReadCostUsd),
    cacheWriteCostUsd: round9(totals.cacheWriteCostUsd),
  }
}

function round9(value) {
  return Math.round(value * 1e9) / 1e9
}

function addSample(state, turn, step, model, time, buckets) {
  const previous = state.last !== null && state.last.turn === turn && state.last.step === step
    ? state.last
    : null
  if (previous !== null && sameBuckets(previous.buckets, buckets)) return state
  const price = priceUsage(model, time, buckets)
  const previousPrice = previous?.price
  const totals = {
    ...state.totals,
    inputTokens: state.totals.inputTokens - (previous?.buckets.inputTokens ?? 0) + buckets.inputTokens,
    outputTokens: state.totals.outputTokens - (previous?.buckets.outputTokens ?? 0) + buckets.outputTokens,
    cacheReadTokens: state.totals.cacheReadTokens - (previous?.buckets.cacheReadTokens ?? 0) + buckets.cacheReadTokens,
    cacheWriteTokens: state.totals.cacheWriteTokens - (previous?.buckets.cacheWriteTokens ?? 0) + buckets.cacheWriteTokens,
    inputCostUsd: state.totals.inputCostUsd - (previousPrice?.inputCostUsd ?? 0) + price.inputCostUsd,
    outputCostUsd: state.totals.outputCostUsd - (previousPrice?.outputCostUsd ?? 0) + price.outputCostUsd,
    cacheReadCostUsd: state.totals.cacheReadCostUsd - (previousPrice?.cacheReadCostUsd ?? 0) + price.cacheReadCostUsd,
    cacheWriteCostUsd: state.totals.cacheWriteCostUsd - (previousPrice?.cacheWriteCostUsd ?? 0) + price.cacheWriteCostUsd,
    requests: state.totals.requests + (previous === null ? 1 : 0),
  }
  return {
    ...state,
    totals,
    // `view` is part of the state so a route-only change can keep the previous
    // view reference and the registry's Object.is gate stays quiet.
    view: viewOf(totals),
    last: { turn, step, buckets, price },
  }
}

const definition = {
  key: 'sessionCost',
  stateVersion: 1,
  stateSchema: passThroughSchema,
  init: () => ({
    route: null,
    totals: { ...ZERO_TOTALS },
    last: null,
    view: viewOf(ZERO_TOTALS),
  }),
  apply: (state, event) => {
    if (event.type === 'llm/retry-started') {
      // A retry starts another billed attempt; the replacement slot must not
      // absorb it (same rule as token-meter's tokenUsage fold).
      return state.last !== null
        && state.last.turn === event.data.turn
        && state.last.step === event.data.step
        ? { ...state, last: null }
        : state
    }
    if (event.type === 'request/header') {
      const config = event.data.header?.config
      const model = typeof config?.model === 'string' ? config.model : state.route
      if (model === state.route) return state
      return { ...state, route: model }
    }
    if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') {
      return state
    }
    const usage = usageOf(event)
    if (usage === undefined) return state
    const source = event.type === 'assistant/message' ? event.data.message?.source : undefined
    const model = typeof source?.model === 'string' ? source.model : state.route
    return addSample(state, event.data.turn, event.data.step, model, event.time, bucketsOf(usage))
  },
  wire: {
    viewSchema: passThroughSchema,
    view: (state) => state.view,
  },
}

/** Host entry: one projection unit; registering it is already an effect on the plugin fiber. */
export const inject = ['sessionProjections']

/** Exposed for the bundle's own smoke check; not part of the plugin contract. */
export const sessionCostProjection = definition

export function apply(ctx) {
  ctx.sessionProjections.register(definition)
}
