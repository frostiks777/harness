import { sessionCostProjection as p } from './index.js'

const OFF_PEAK = Date.UTC(2026, 9, 24, 12, 0) // Saturday
const PEAK = Date.UTC(2026, 9, 26, 2, 0) // Monday 02:00 UTC

function message(time, turn, step, input, output, cacheRead = 0, model = 'deepseek-flash') {
  return {
    type: 'assistant/message',
    seq: 1,
    time,
    data: {
      turn,
      step,
      message: { role: 'assistant', source: { kind: 'model', provider: 'deepseek-account', model }, content: [] },
      stream: [],
      usage: { inputTokens: input, outputTokens: output, cacheReadTokens: cacheRead },
    },
  }
}

function header(model) {
  return {
    type: 'request/header',
    seq: 0,
    time: PEAK,
    data: { header: { config: { provider: 'deepseek-account', model } }, reason: 'initial' },
  }
}

let state = p.init()
state = p.apply(state, message(OFF_PEAK, 1, 1, 1_000_000, 1_000_000))
console.log('off-peak flash 1M+1M =', p.wire.view(state).costUsd, '(expect 0.75)')

state = p.init()
state = p.apply(state, message(PEAK, 1, 1, 1_000_000, 1_000_000))
console.log('peak flash 1M+1M =', p.wire.view(state).costUsd, '(expect 1.5)')

state = p.apply(state, message(PEAK, 1, 2, 0, 0, 1_000_000))
console.log('cache read 1M peak =', p.wire.view(state).costUsd, '(expect 1.506) requests', p.wire.view(state).requests)

// A streaming sample inside one step is replaced by the final message.
state = p.apply(state, {
  type: 'assistant/attempt', seq: 2, time: PEAK,
  data: { turn: 2, step: 1, stream: [{ type: 'chunk', time: PEAK, chunk: { type: 'usage', usage: { inputTokens: 500, outputTokens: 100 } } }] },
})
const afterAttempt = p.wire.view(state).costUsd
state = p.apply(state, message(PEAK, 2, 2, 500, 100))
const afterMessage = p.wire.view(state).costUsd
console.log('attempt then different step adds request:', (afterMessage - afterAttempt).toFixed(6), 'requests', p.wire.view(state).requests)

// Same turn/step settlement replaces (not adds) the sample.
const before = p.wire.view(state).requests
state = p.apply(state, message(PEAK, 2, 2, 700, 140))
console.log('same step replacement keeps requests:', p.wire.view(state).requests === before, 'cost grew:', p.wire.view(state).costUsd > afterMessage)

// An unknown route falls back to Flash pricing.
state = p.init()
state = p.apply(state, message(OFF_PEAK, 1, 1, 1_000_000, 0, 0, 'some-unknown-model'))
console.log('unknown route fallback =', p.wire.view(state).costUsd, '(expect 0.15)')

// Route-only change must keep the view reference stable.
state = p.init()
state = p.apply(state, header('deepseek-flash'))
const viewRef = p.wire.view(state)
state = p.apply(state, header('deepseek-v4-pro'))
console.log('route change keeps view:', p.wire.view(state) === viewRef)
