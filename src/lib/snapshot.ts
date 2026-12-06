import type { Account, Portfolio, SheetData } from '../types'
import { to_ts } from './dates'
import { EMERGENCY_TAG, INVEST_TYPES, cash_currency_label, invest_bucket } from './portfolio'

const TYPE_LABEL: Record<string, string> = { TW_STOCK: '台股', US_STOCK: '美股', CRYPTO: '加密貨幣' }
const SALARY = /salary|薪/i

/** Plain number for machine reading: no thousands separators, trailing zeros dropped */
function n(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return ''
  return String(Number(v.toFixed(digits)))
}

const pct = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '' : `${n(v * 100, 2)}%`)
const money_digits = (currency: string) => (currency === 'TWD' ? 0 : currency === 'USDT' ? 6 : 2)

function fmt_dt(ts: number | null, with_time = true): string {
  if (ts == null) return ''
  const d = new Date(ts)
  const p = (x: number) => String(x).padStart(2, '0')
  const date = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
  return with_time ? `${date} ${p(d.getHours())}:${p(d.getMinutes())}` : date
}

function table(header: string[], rows: string[][]): string {
  if (rows.length === 0) return '(none)'
  const clean = (c: string) => c.replace(/\|/g, '/').replace(/\s+/g, ' ').trim()
  return [header, header.map(() => '---'), ...rows].map((r) => `| ${r.map(clean).join(' | ')} |`).join('\n')
}

function purpose(a: Account): string {
  if (a.note.includes(EMERGENCY_TAG)) return 'emergency fund'
  const bucket = invest_bucket(a)
  return bucket ? `invest: ${bucket}` : 'other (spending / bills)'
}

/**
 * Markdown snapshot of the current portfolio, structured so it can be pasted into notes or a discussion as-is.
 * `days` limits trades / flows / income to the recent period; null = since the opening date.
 */
export function build_snapshot(sheet: SheetData, portfolio: Portfolio, days: number | null, now = Date.now()): string {
  const { totals, fx_rate } = portfolio
  const accounts = new Map(sheet.accounts.map((a) => [a.account, a]))
  const label_of = (name: string) => {
    const a = accounts.get(name)
    return a ? cash_currency_label(a) : ''
  }
  const opening = Math.min(...sheet.accounts.map((a) => to_ts(a.opening_date) ?? Infinity))
  const since = days == null ? opening : now - days * 86_400_000
  const in_period = (ts: number | null) => ts != null && ts >= since && ts <= now
  const total = totals.value_twd
  const share = (v: number) => (total ? pct(v / total) : '')

  const out: string[] = []
  out.push('# Portfolio snapshot')
  out.push(
    [
      `- As of: ${fmt_dt(now)} (${Intl.DateTimeFormat().resolvedOptions().timeZone})`,
      `- Base currency: TWD. USD/TWD = ${n(fx_rate, 4)} (${portfolio.fx_source}). USDT is treated as USD.`,
      `- Records period: ${fmt_dt(since, false)} ~ ${fmt_dt(now, false)}${days == null ? ' (since opening date)' : ` (last ${days} days)`}`,
      '- All balances below already include every record up to the as-of time (trades, transfers, income).',
    ].join('\n'),
  )

  // Whether this month's salary has arrived: the latest salary-like income, any period
  const salary = sheet.transfers
    .filter((t) => !t.from_account && t.to_account && SALARY.test(t.note))
    .map((t) => ({ t, ts: to_ts(t.datetime) }))
    .filter((x) => x.ts != null && x.ts <= now)
    .sort((a, b) => b.ts! - a.ts!)[0]
  if (salary) {
    const cur = label_of(salary.t.to_account)
    out.push(
      `- Latest salary: ${fmt_dt(salary.ts, false)} "${salary.t.note}" ${n(salary.t.amount, money_digits(cur))} ${cur} into ${salary.t.to_account} (included in balances)`,
    )
  }

  out.push('\n## Allocation (TWD)')
  const { invest, other, emergency } = portfolio.cash_split
  out.push(
    table(
      ['category', 'value_twd', 'share_of_total'],
      [
        ['Total', n(total, 0), '100%'],
        ...INVEST_TYPES.map((t) => [`${TYPE_LABEL[t]} (${t})`, n(totals.by_type[t], 0), share(totals.by_type[t])]),
        ['Cash: waiting to invest', n(invest, 0), share(invest)],
        ['Cash: other (spending, bills, rent)', n(other, 0), share(other)],
        ['Cash: emergency fund', n(emergency, 0), share(emergency)],
      ],
    ),
  )
  out.push(
    `\nInvested cost ${n(totals.invested_cost_twd, 0)} TWD, unrealized P/L ${n(totals.invested_pnl_twd, 0)} TWD (${pct(totals.invested_pnl_pct)}). USD cost is converted at today's rate, so P/L excludes FX effects.`,
  )

  out.push('\n## Holdings')
  const positions = portfolio.groups.flatMap((g) => g.positions)
  out.push(
    table(
      ['account', 'type', 'symbol', 'name', 'quantity', 'avg_cost', 'price', 'quote_ccy', 'value', 'value_twd', 'weight_in_type', 'weight_in_total', 'unrealized_pnl', 'pnl_pct', 'expected_return'],
      positions.map((p) => {
        const h = p.holding
        const ccy = h.type === 'CRYPTO' ? 'USDT' : h.currency
        const type_total = totals.by_type[h.type as keyof typeof totals.by_type] ?? 0
        return [
          h.account,
          h.type,
          h.symbol,
          h.name,
          n(h.quantity, 8),
          n(h.avg_cost, 4),
          n(p.price, 4),
          ccy,
          n(p.value, 2),
          n(p.value_twd, 0),
          type_total && p.value_twd != null ? pct(p.value_twd / type_total) : '',
          p.value_twd != null ? share(p.value_twd) : '',
          n(p.pnl, 2),
          pct(p.pnl_pct),
          h.expected_return != null ? `${h.expected_return}%` : '',
        ]
      }),
    ),
  )

  out.push('\n## Cash waiting to invest, by market')
  out.push(
    table(
      ['market', 'value_twd', 'accounts (available)'],
      portfolio.invest_cash.map((b) => [
        b.type ? TYPE_LABEL[b.type] : `reserve: ${b.bucket}`,
        n(b.value_twd, 0),
        b.accounts
          .filter((a) => Math.abs(a.available) >= 0.005)
          .map((a) => {
            const cur = cash_currency_label(a.account)
            return `${a.account.account} ${n(a.available, money_digits(cur))} ${cur}`
          })
          .join('; '),
      ]),
    ),
  )

  out.push('\n## Cash accounts')
  const all_cash = [...portfolio.accounts, ...portfolio.groups.flatMap((g) => g.cash)]
  out.push(
    table(
      ['account', 'type', 'currency', 'balance', 'pending_settlement', 'available', 'available_twd', 'purpose', 'note'],
      all_cash
        .filter((a) => Math.abs(a.balance) >= 0.005 || Math.abs(a.pending) >= 0.005)
        .map((a) => {
          const cur = cash_currency_label(a.account)
          const d = money_digits(cur)
          return [
            a.account.account,
            a.account.type,
            cur,
            n(a.balance, d),
            Math.abs(a.pending) >= 0.005 ? n(a.pending, d) : '',
            n(a.available, d),
            n(a.available_twd, 0),
            purpose(a.account),
            a.account.note,
          ]
        }),
    ),
  )

  out.push('\n## Trades in period')
  out.push(
    table(
      ['trade_date', 'settle_date', 'account', 'action', 'symbol', 'quantity', 'price', 'fee', 'fee_ccy', 'tax', 'amount', 'cash_account', 'note'],
      sheet.trades
        .map((t) => ({ t, ts: to_ts(t.trade_date) }))
        .filter((x) => in_period(x.ts))
        .sort((a, b) => a.ts! - b.ts!)
        .map(({ t, ts }) => {
          const cur = label_of(t.cash_account)
          return [
            fmt_dt(ts, false),
            fmt_dt(to_ts(t.settle_date), false),
            t.account,
            t.action,
            t.symbol,
            n(t.quantity, 8),
            n(t.price, 6),
            n(t.fee, 8),
            t.fee_currency || cur,
            n(t.tax, 2),
            `${n(t.amount, money_digits(cur))} ${cur}`,
            t.cash_account,
            t.note,
          ]
        }),
    ),
  )

  // Investment-related only: either side is in the investment scope (or a currency purchase)
  const in_scope = (name: string) => {
    const a = accounts.get(name)
    return Boolean(a && invest_bucket(a))
  }
  out.push('\n## Investment cash flows in period')
  out.push(
    table(
      ['datetime', 'from', 'to', 'amount', 'fee', 'received', 'rate', 'note'],
      sheet.transfers
        .map((t) => ({ t, ts: to_ts(t.datetime) }))
        .filter(({ t, ts }) => in_period(ts) && (in_scope(t.from_account) || in_scope(t.to_account) || t.price != null))
        .sort((a, b) => a.ts! - b.ts!)
        .map(({ t, ts }) => {
          const from_cur = label_of(t.from_account)
          const to_cur = label_of(t.to_account)
          const received = t.to_amount ?? t.amount
          return [
            fmt_dt(ts),
            t.from_account || '(income)',
            t.to_account || '(expense)',
            t.from_account ? `${n(t.amount, money_digits(from_cur))} ${from_cur}` : `${n(t.amount, money_digits(to_cur))} ${to_cur}`,
            t.fee ? `${n(t.fee, 6)} ${from_cur}` : '',
            t.to_account ? `${n(received, money_digits(to_cur))} ${to_cur}${t.to_fee ? ` (after fee ${n(t.to_fee, 6)})` : ''}` : '',
            t.price != null ? `${n(t.price, 4)} TWD per unit` : '',
            t.note,
          ]
        }),
    ),
  )

  const moves = (sheet.moves ?? []).map((m) => ({ m, ts: to_ts(m.datetime) })).filter((x) => in_period(x.ts))
  if (moves.length > 0) {
    out.push('\n## Crypto transfers in period')
    out.push(
      table(
        ['datetime', 'from', 'to', 'symbol', 'sent', 'network_fee', 'received', 'note'],
        moves.map(({ m, ts }) => [
          fmt_dt(ts),
          m.from_account,
          m.to_account,
          m.symbol,
          n(m.quantity, 8),
          n(m.fee, 8),
          n((m.quantity ?? 0) - (m.fee ?? 0), 8),
          m.note,
        ]),
      ),
    )
  }

  out.push('\n## Income in period')
  out.push(
    table(
      ['datetime', 'to', 'amount', 'note'],
      sheet.transfers
        .map((t) => ({ t, ts: to_ts(t.datetime) }))
        .filter(({ t, ts }) => in_period(ts) && !t.from_account && t.to_account)
        .sort((a, b) => a.ts! - b.ts!)
        .map(({ t, ts }) => {
          const cur = label_of(t.to_account)
          return [fmt_dt(ts), t.to_account, `${n(t.amount, money_digits(cur))} ${cur}`, t.note]
        }),
    ),
  )

  if (portfolio.shortfalls.length > 0 || portfolio.warnings.length > 0) {
    out.push('\n## Alerts')
    for (const s of portfolio.shortfalls) {
      out.push(`- Settlement shortfall: ${s.account} needs ${n(s.amount, 2)} ${s.currency} by ${fmt_dt(s.settle_ts, false)}`)
    }
    for (const w of portfolio.warnings) out.push(`- Data warning: ${w}`)
  }

  out.push(`
## How to read this
- Sources: holdings/accounts are the opening snapshot; trades, transfers and crypto transfers since then are replayed on top.
- Holding quantity and avg_cost are after all trades (moving-average cost; fees included in cost). Crypto is priced in USDT.
- "available" = balance + pending settlement (Taiwan stocks settle T+2; a pending buy is negative). Use available for spendable cash.
- Cash purpose: "invest: X" = cash earmarked for holding account X (or a named reserve such as 總儲備); "emergency fund" and "other" are outside the investment scope.
- Investment cash flows list only transfers touching the investment scope; everyday spending is omitted on purpose.
- A transfer with a rate is a currency purchase/sale (TWD -> USD/USDT or back), recorded as a trade by the user.`)

  return out.join('\n')
}
