window.__ModuleLoader__.load({
  id: '@local/dsh-session-cost',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Dictionary namespace owned by this plugin. */
    const NS = 'sessionCost'

    const en = {
      'spend.title': 'Estimated session spend',
      'spend.input': 'Input (cache miss)',
      'spend.cacheRead': 'Input (cache hit)',
      'spend.cacheWrite': 'Cache write',
      'spend.output': 'Output',
      'spend.requests': '{count} model requests',
      'spend.note': 'DeepSeek API prices with each request priced at its peak or off-peak rate',
      'spend.aria': '{amount} estimated session spend',
      'spend.tokens': '{count} tokens',
    }

    const zh = {
      'spend.title': '本次会话预计花费',
      'spend.input': '输入（缓存未命中）',
      'spend.cacheRead': '输入（缓存命中）',
      'spend.cacheWrite': '缓存写入',
      'spend.output': '输出',
      'spend.requests': '{count} 次模型请求',
      'spend.note': '按 DeepSeek API 价格，每次请求按高峰或空闲时段计价',
      'spend.aria': '本次会话预计花费 {amount}',
      'spend.tokens': '{count} tokens',
    }

    const CSS = `
.dsh-spend-anchor{min-width:0;font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:calc(20px + var(--dsh-content-font-delta-secondary,0px));display:inline-flex}
.dsh-spend-pill{box-sizing:border-box;border-radius:var(--dsw-radius-sm);max-width:100%;color:var(--dsw-alias-label-tertiary);font:inherit;font-variant-numeric:tabular-nums;line-height:inherit;white-space:nowrap;background:0 0;border:none;align-items:center;gap:6px;padding:1px 8px;display:inline-flex}
.dsh-spend-pill svg{flex:none;width:14px;height:14px}
.dsh-spend-label{text-overflow:ellipsis;min-width:0;overflow:hidden}
`

    const tokenFormat = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
    const exactFormat = new Intl.NumberFormat('en')

    function usd(value) {
      if (!Number.isFinite(value)) return '—'
      if (value === 0) return '$0.00'
      if (value < 0.0001) return '<$0.0001'
      const digits = value < 0.01 ? 4 : value < 1 ? 3 : 2
      return '$' + value.toFixed(digits)
    }

    function line(t, labelKey, tokens, cost) {
      if (!(tokens > 0)) return null
      return `${t(labelKey)}: ${tokenFormat.format(tokens)} · ${usd(cost)}`
    }

    function CoinIcon() {
      return h('svg', {
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.25,
        strokeLinecap: 'round',
        'aria-hidden': true,
      }, [
        h('circle', { key: 'c', cx: 8, cy: 8, r: 6.25, opacity: 0.45 }),
        h('path', {
          key: 's',
          d: 'M9.9 5.7c-.5-.5-1.2-.8-1.9-.8-1.15 0-2 .6-2 1.45S6.65 7.6 8 7.8c1.35.2 2.15.7 2.15 1.55 0 .85-.85 1.45-2.05 1.45-.75 0-1.45-.3-2-.8',
        }),
        h('path', { key: 'b', d: 'M8 3.4v9.2' }),
      ])
    }

    function SpendPill({ useProjection, t }) {
      const spend = useProjection('sessionCost')
      if (spend === undefined || spend.requests === 0) return null
      const amount = '≈ ' + usd(spend.costUsd)
      const title = [
        t('spend.title'),
        line(t, 'spend.input', spend.inputTokens, spend.inputCostUsd),
        line(t, 'spend.cacheRead', spend.cacheReadTokens, spend.cacheReadCostUsd),
        line(t, 'spend.cacheWrite', spend.cacheWriteTokens, spend.cacheWriteCostUsd),
        line(t, 'spend.output', spend.outputTokens, spend.outputCostUsd),
        t('spend.requests', { count: exactFormat.format(spend.requests) }),
        t('spend.note'),
      ].filter(Boolean).join('\n')
      return h('span', {
        className: 'dsh-spend-anchor',
        'data-composer-stat': 'cost',
      }, h('span', {
        className: 'dsh-spend-pill',
        role: 'note',
        title,
        'aria-label': t('spend.aria', { amount }),
      }, [
        h(CoinIcon, { key: 'icon' }),
        h('span', { key: 'label', className: 'dsh-spend-label' }, amount),
      ]))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'session-cost dictionaries')
        ctx.effect(() => {
          if (typeof document === 'undefined') return
          const tag = document.createElement('style')
          tag.dataset.plugin = '@local/dsh-session-cost'
          tag.dataset.pluginCss = '@local/dsh-session-cost/session-cost.css'
          tag.textContent = CSS
          document.head.appendChild(tag)
          return () => tag.remove()
        }, 'session-cost styles')
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'cost',
          order: 2,
          locale: NS,
        }, SpendPill))
      },
    }
  },
})
