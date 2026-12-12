import { useMemo, useState, type FormEvent } from 'react'
import {
  compact_to_datetime_input,
  datetime_input_to_compact,
  fmt_compact_datetime,
  parse_compact,
} from '../lib/dates'
import { fmt_money, fmt_qty, parse_num } from '../lib/format'
import { cash_currency_label } from '../lib/portfolio'
import { expand_note, has_template } from '../lib/presets'
import type { Account, Holding, NewMove, NewTransfer, Preset } from '../types'
import { CALC_BOX, CALC_INPUT, CalcRow, Field, NumberInput, Segmented, Select, TextInput } from './form_fields'

type Mode = 'TRANSFER' | 'INCOME' | 'EXPENSE'

const MODES: { value: Mode; label: string }[] = [
  { value: 'TRANSFER', label: '轉帳' },
  { value: 'INCOME', label: '收入' },
  { value: 'EXPENSE', label: '支出' },
]

const NOTE_HINT: Record<Mode, string> = {
  TRANSFER: '',
  INCOME: '例如：薪水、年終、分紅',
  EXPENSE: '例如：提領現金',
}

// Select values: cash accounts by name, coins as "coin:<account>|<symbol>"
const COIN = 'coin:'
const coin_value = (account: string, symbol: string) => `${COIN}${account}|${symbol}`
function parse_coin(v: string): { account: string; symbol: string } | null {
  if (!v.startsWith(COIN)) return null
  const [account, symbol] = v.slice(COIN.length).split('|')
  return { account, symbol }
}

interface Props {
  accounts: Account[]
  holdings: Holding[]
  presets: Preset[]
  submitting: boolean
  on_submit: (record: Omit<NewTransfer, 'id'>) => void
  /** Coin withdrawals (e.g. exchange -> cold wallet) move holdings, not cash */
  on_submit_move: (record: Omit<NewMove, 'id'>) => void
}

/** Transfer between own accounts (cash or crypto), income (outside -> account) or expense (account -> outside) */
export function TransferForm({ accounts, holdings, presets, submitting, on_submit, on_submit_move }: Props) {
  const [mode, set_mode] = useState<Mode>('TRANSFER')
  const [datetime, set_datetime] = useState(() => fmt_compact_datetime(new Date()))
  const [from_sel, set_from] = useState('')
  const [to_sel, set_to] = useState('')
  const [amount, set_amount] = useState('')
  const [to_amount, set_to_amount] = useState('')
  const [fee, set_fee] = useState('')
  const [note, set_note] = useState('')
  const [error, set_error] = useState<string | null>(null)

  const coins = useMemo(() => holdings.filter((h) => h.type === 'CRYPTO'), [holdings])

  const has_from = mode !== 'INCOME'
  const has_to = mode !== 'EXPENSE'
  const coin = mode === 'TRANSFER' ? parse_coin(from_sel) : null
  const from = has_from && !coin ? from_sel : ''
  const to = has_to && !coin ? to_sel : ''
  const coin_to = coin ? (parse_coin(to_sel)?.account ?? '') : ''

  const from_acc = accounts.find((a) => a.account === from)
  const to_acc = accounts.find((a) => a.account === to)
  const from_cur = from_acc?.currency ?? ''
  const to_cur = to_acc?.currency ?? ''
  const from_label = from_acc ? cash_currency_label(from_acc) : ''
  const to_label = to_acc ? cash_currency_label(to_acc) : ''
  const cross = Boolean(from_cur && to_cur && from_cur !== to_cur)
  const unit = coin ? coin.symbol : has_from ? from_label : to_label

  // Amount is what arrives; the fee is charged on top to the sender
  const a = parse_num(amount)
  const ta = parse_num(to_amount)
  const f = has_from ? (parse_num(fee) ?? 0) : 0
  const debit = a != null && !Number.isNaN(a + f) ? a + f : null
  const received = cross ? ta : a
  const rate = cross && a && ta && a > 0 && ta > 0 ? Math.max(a, ta) / Math.min(a, ta) : null

  // Templates resolve against the transfer's own date, not today
  const ref_date = parse_compact(datetime)
  const expand = (t: string) => (ref_date ? expand_note(t, ref_date, rate) : t)
  const final_note = expand(note.trim())
  const chips = presets.filter((p) => p.kind === mode || p.kind === 'ALL' || p.kind === '')

  const handle_submit = (e: FormEvent) => {
    e.preventDefault()
    const problems: string[] = []
    if (!parse_compact(datetime) || datetime.length !== 15) problems.push('請選擇時間')
    if (has_from && !from_sel) problems.push('請選擇轉出帳戶')
    if (has_to && !(coin ? coin_to : to)) problems.push('請選擇轉入帳戶')
    if (from && from === to) problems.push('轉出與轉入帳戶不可相同')
    if (!(a != null && a > 0)) problems.push(coin ? '數量必須大於 0' : '金額必須大於 0')
    if (cross && !(ta != null && ta > 0)) problems.push('跨幣別轉帳請填寫轉入金額')
    if (Number.isNaN(f) || f < 0) problems.push('手續費必須是非負數')
    if (has_template(final_note)) problems.push('備註中的 {rate} 需要跨幣別的轉出與轉入金額')
    if (problems.length) return set_error(problems.join('、'))

    set_error(null)
    if (coin) {
      // Move record: quantity leaves the source, quantity - fee arrives
      return on_submit_move({
        datetime,
        from_account: coin.account,
        to_account: coin_to,
        symbol: coin.symbol,
        quantity: debit!,
        fee: parse_num(fee) ?? '',
        note: final_note,
      })
    }
    on_submit({
      datetime,
      from_account: from,
      to_account: to,
      amount: a!,
      to_amount: cross ? ta! : '',
      fee: has_from ? (parse_num(fee) ?? '') : '',
      price: '',
      to_fee: '',
      note: final_note,
    })
  }

  const cash_options = accounts.map((acc) => (
    <option key={acc.account} value={acc.account}>
      {acc.account} ({cash_currency_label(acc)})
    </option>
  ))
  const coin_options = (only?: { account: string; symbol: string }) =>
    coins
      .filter((h) => !only || (h.symbol === only.symbol && h.account !== only.account))
      .map((h) => (
        <option key={`${h.account}|${h.symbol}`} value={coin_value(h.account, h.symbol)}>
          {h.account} · {h.symbol}
        </option>
      ))

  const change_from = (v: string) => {
    set_from(v)
    // Switching between cash and coin invalidates the destination
    if (Boolean(parse_coin(v)) !== Boolean(parse_coin(to_sel))) set_to('')
  }

  return (
    <form onSubmit={handle_submit} onChange={() => set_error(null)} className="space-y-4">
      <Segmented options={MODES} value={mode} on_change={set_mode} />

      <Field label="時間">
        <TextInput
          type="datetime-local"
          step={1}
          value={compact_to_datetime_input(datetime)}
          onChange={(e) => set_datetime(datetime_input_to_compact(e.target.value))}
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        {has_from && (
          <Field label="轉出帳戶">
            <Select value={from_sel} onChange={(e) => change_from(e.target.value)}>
              <option value="">請選擇</option>
              {cash_options}
              {mode === 'TRANSFER' && coins.length > 0 && <optgroup label="加密貨幣">{coin_options()}</optgroup>}
            </Select>
          </Field>
        )}
        {has_to && (
          <Field label="轉入帳戶">
            <Select value={to_sel} onChange={(e) => set_to(e.target.value)}>
              <option value="">請選擇</option>
              {coin ? coin_options(coin) : cash_options}
            </Select>
          </Field>
        )}
      </div>

      <div className={CALC_BOX}>
        <p className="mb-1 text-xs text-slate-500">
          {coin ? '數量' : '金額'}
          {unit ? ` (${unit})` : ''}
        </p>
        <CalcRow
          sign=""
          label={mode !== 'TRANSFER' ? '金額' : coin ? '到帳數量' : cross ? '轉出金額' : '轉入金額'}
        >
          <NumberInput value={amount} onChange={(e) => set_amount(e.target.value)} className={CALC_INPUT} />
        </CalcRow>
        {has_from && (
          <>
            <CalcRow sign="+" label={coin ? '網路手續費' : '手續費'}>
              <NumberInput value={fee} onChange={(e) => set_fee(e.target.value)} placeholder="0" className={CALC_INPUT} />
            </CalcRow>
            <div className="my-1.5 border-t border-slate-600" />
            <CalcRow sign="=" label={coin ? '轉出數量' : '扣款'} strong>
              <span className="px-3 font-medium text-slate-100">
                {debit == null ? '—' : coin ? fmt_qty(debit) : fmt_money(debit, from_label)}
              </span>
            </CalcRow>
          </>
        )}
        {cross && (
          <CalcRow sign="" label={`轉入金額 (${to_label})`}>
            <NumberInput value={to_amount} onChange={(e) => set_to_amount(e.target.value)} className={CALC_INPUT} />
          </CalcRow>
        )}
      </div>

      <Field label="備註" hint={has_template(note) && final_note !== note ? `將記錄為：${final_note}` : undefined}>
        <TextInput
          value={note}
          maxLength={200}
          placeholder={NOTE_HINT[mode]}
          onChange={(e) => set_note(e.target.value)}
        />
      </Field>

      {chips.length > 0 && (
        <div className="-mt-2 flex flex-wrap gap-1.5">
          {chips.map((p) => (
            <button
              key={p.note}
              type="button"
              onClick={() => set_note(p.note)}
              className={`rounded-full px-2.5 py-1 text-xs ${
                note === p.note ? 'bg-sky-700 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {expand(p.note)}
            </button>
          ))}
        </div>
      )}

      {a != null && !Number.isNaN(a) && a > 0 && (coin ? coin_to : from || to) && (
        <p className="rounded-lg bg-slate-800/60 px-3 py-2 text-sm text-slate-300">
          {coin ? (
            <>
              {coin.account} −{debit != null ? fmt_qty(debit) : '—'} {coin.symbol}
              <br />
              {coin_to} +{fmt_qty(a)} {coin.symbol}
            </>
          ) : (
            <>
              {from && (
                <>
                  {from} −{debit != null ? fmt_money(debit, from_label) : '—'} {from_label}
                  {to && <br />}
                </>
              )}
              {to && (
                <>
                  {to} +{received != null && !Number.isNaN(received) ? fmt_money(received, to_label) : '—'} {to_label}
                </>
              )}
            </>
          )}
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
