import { useState, type FormEvent, type ReactNode } from 'react'
import { compact_to_datetime_input, datetime_input_to_compact, fmt_compact_datetime, parse_compact } from '../lib/dates'
import { fmt_money, fmt_qty, parse_num } from '../lib/format'
import { cash_currency_label } from '../lib/portfolio'
import type { Account, NewTransfer } from '../types'
import { CALC_BOX, CALC_INPUT, CalcRow, Field, NumberInput, Segmented, Select, TextInput } from './form_fields'

interface Props {
  /** TWD account the currency is bought with / sold into */
  account: Account
  targets: Account[]
  action: 'BUY' | 'SELL'
  /** Account select, laid out next to the symbol select */
  account_field: ReactNode
  submitting: boolean
  on_submit: (record: Omit<NewTransfer, 'id'>) => void
}

function round_cash(v: number, currency: string): number {
  return currency === 'TWD' ? Math.round(v * 100) / 100 : Math.round(v * 1e8) / 1e8
}

/**
 * Buying / selling a currency (USD at a bank, USDT at an exchange) as a trade.
 * Stored as a cross-currency transfer between the TWD account and its foreign-currency sibling.
 */
export function FxTradeFields({ account, targets, action, account_field, submitting, on_submit }: Props) {
  const [target_name, set_target] = useState(targets[0]?.account ?? '')
  const [datetime, set_datetime] = useState(() => fmt_compact_datetime(new Date()))
  const [quantity, set_quantity] = useState('')
  const [price, set_price] = useState('')
  const [fee, set_fee] = useState('')
  const [fee_in_foreign, set_fee_in_foreign] = useState(false)
  const [total, set_total] = useState('')
  const [note, set_note] = useState('')
  const [error, set_error] = useState<string | null>(null)

  const target = targets.find((a) => a.account === target_name) ?? targets[0]
  const sym = cash_currency_label(target)
  const buy = action === 'BUY'

  const q = parse_num(quantity)
  const p = parse_num(price)
  const f = parse_num(fee) ?? 0
  const twd_fee = fee_in_foreign ? 0 : f
  const foreign_fee = fee_in_foreign ? f : 0
  const gross = q != null && p != null && !Number.isNaN(q * p) ? q * p : null
  const computed = gross != null && !Number.isNaN(f) ? round_cash(buy ? gross + twd_fee : gross - twd_fee, 'TWD') : null
  const twd_total = parse_num(total) ?? computed
  const net_qty = q != null && !Number.isNaN(q + f) ? round_cash(buy ? q - foreign_fee : q + foreign_fee, target.currency) : null

  const handle_submit = (e: FormEvent) => {
    e.preventDefault()
    const problems: string[] = []
    if (!parse_compact(datetime) || datetime.length !== 15) problems.push('請選擇成交時間')
    if (!(q != null && q > 0)) problems.push('數量必須大於 0')
    if (!(p != null && p > 0)) problems.push('成交價必須大於 0')
    if (Number.isNaN(f) || f < 0) problems.push('手續費必須是非負數')
    if (fee_in_foreign && q != null && f >= q) problems.push('手續費必須小於成交數量')
    if (!(twd_total != null && twd_total > 0)) problems.push('金額必須大於 0')
    if (problems.length) return set_error(problems.join('、'))

    set_error(null)
    const fee_or_blank = (v: number) => (v > 0 ? v : '')
    // BUY: TWD -> foreign; SELL: foreign -> TWD. `fee` is charged on the from side, `to_fee` on the to side
    on_submit(
      buy
        ? {
            datetime,
            from_account: account.account,
            to_account: target.account,
            amount: round_cash(twd_total! - twd_fee, 'TWD'),
            fee: fee_or_blank(twd_fee),
            to_amount: net_qty!,
            to_fee: fee_or_blank(foreign_fee),
            price: p!,
            note: note.trim(),
          }
        : {
            datetime,
            from_account: target.account,
            to_account: account.account,
            amount: q!,
            fee: fee_or_blank(foreign_fee),
            to_amount: twd_total!,
            to_fee: fee_or_blank(twd_fee),
            price: p!,
            note: note.trim(),
          },
    )
  }

  return (
    <form onSubmit={handle_submit} onChange={() => set_error(null)} className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        {account_field}
        <Field label="標的">
          <Select value={target.account} onChange={(e) => set_target(e.target.value)}>
            {targets.map((a) => (
              <option key={a.account} value={a.account}>
                {targets.length > 1 ? `${cash_currency_label(a)} (${a.account})` : cash_currency_label(a)}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <Field label="成交時間">
        <TextInput
          type="datetime-local"
          step={1}
          value={compact_to_datetime_input(datetime)}
          onChange={(e) => set_datetime(datetime_input_to_compact(e.target.value))}
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label={`成交數量 (${sym})`}>
          <NumberInput value={quantity} onChange={(e) => set_quantity(e.target.value)} />
        </Field>
        <Field label="成交價 (TWD)">
          <NumberInput value={price} onChange={(e) => set_price(e.target.value)} />
        </Field>
      </div>

      <Field label="手續費幣別">
        <Segmented
          options={[
            { value: 'twd', label: 'TWD' },
            { value: 'foreign', label: sym },
          ]}
          value={fee_in_foreign ? 'foreign' : 'twd'}
          on_change={(v) => set_fee_in_foreign(v === 'foreign')}
        />
      </Field>

      {fee_in_foreign && (
        <div className={CALC_BOX}>
          <p className="mb-1 text-xs text-slate-500">數量 ({sym})</p>
          <CalcRow sign="" label="成交數量">
            <span className="px-3 text-slate-200">{q != null && !Number.isNaN(q) ? fmt_qty(q) : '—'}</span>
          </CalcRow>
          <CalcRow sign={buy ? '−' : '+'} label="手續費">
            <NumberInput value={fee} onChange={(e) => set_fee(e.target.value)} placeholder="0" className={CALC_INPUT} />
          </CalcRow>
          <div className="my-1.5 border-t border-slate-600" />
          <CalcRow sign="=" label={buy ? '到帳數量' : '扣除數量'} strong>
            <span className="px-3 font-medium text-slate-100">{net_qty != null ? fmt_qty(net_qty) : '—'}</span>
          </CalcRow>
        </div>
      )}

      <div className={CALC_BOX}>
        <p className="mb-1 text-xs text-slate-500">金額 (TWD)</p>
        <CalcRow sign="" label="成交價金" sub="成交數量 × 成交價">
          <span className="px-3 text-slate-200">{gross != null ? fmt_money(gross, 'TWD') : '—'}</span>
        </CalcRow>
        {!fee_in_foreign && (
          <CalcRow sign={buy ? '+' : '−'} label="手續費">
            <NumberInput value={fee} onChange={(e) => set_fee(e.target.value)} placeholder="0" className={CALC_INPUT} />
          </CalcRow>
        )}
        <div className="my-1.5 border-t border-slate-600" />
        <CalcRow sign="=" label={buy ? '應付金額' : '應收金額'} sub="留空則用試算結果" strong>
          <NumberInput
            value={total}
            onChange={(e) => set_total(e.target.value)}
            placeholder={computed != null ? String(computed) : ''}
            className={CALC_INPUT}
          />
        </CalcRow>
      </div>

      <Field label="備註">
        <TextInput value={note} maxLength={200} onChange={(e) => set_note(e.target.value)} />
      </Field>

      {twd_total != null && !Number.isNaN(twd_total) && net_qty != null && (
        <p className="rounded-lg bg-slate-800/60 px-3 py-2 text-sm text-slate-300">
          {account.account} {buy ? '−' : '+'}
          {fmt_money(twd_total, 'TWD')} TWD
          <br />
          {target.account} {buy ? '+' : '−'}
          {fmt_qty(net_qty)} {sym}
        </p>
      )}

      {error && <p className="text-sm text-rose-400">{error}</p>}

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-lg bg-sky-600 py-2.5 font-medium hover:bg-sky-500 active:bg-sky-700 disabled:opacity-50"
      >
        {submitting ? '送出中…' : '送出'}
      </button>
    </form>
  )
}
