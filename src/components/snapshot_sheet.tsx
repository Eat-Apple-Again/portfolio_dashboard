import { useMemo, useState } from 'react'
import { build_snapshot } from '../lib/snapshot'
import type { Portfolio, SheetData } from '../types'
import { Segmented } from './form_fields'
import { Sheet, SheetHeader } from './sheet'

type Period = '7' | '30' | '90' | 'all'

const PERIODS: { value: Period; label: string }[] = [
  { value: '7', label: '7 天' },
  { value: '30', label: '30 天' },
  { value: '90', label: '90 天' },
  { value: 'all', label: '全部' },
]

interface Props {
  sheet: SheetData
  portfolio: Portfolio
  hide: boolean
  on_close: () => void
}

/** Copies a Markdown snapshot of the portfolio (holdings, cash, recent records) to the clipboard */
export function SnapshotSheet({ sheet, portfolio, hide, on_close }: Props) {
  const [period, set_period] = useState<Period>('30')
  const [status, set_status] = useState<string | null>(null)

  const text = useMemo(
    () => build_snapshot(sheet, portfolio, period === 'all' ? null : Number(period)),
    [sheet, portfolio, period],
  )

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      set_status('已複製')
    } catch {
      set_status('複製失敗：瀏覽器不允許存取剪貼簿')
    }
  }

  return (
    <Sheet on_close={on_close} size="lg">
      <SheetHeader eyebrow="複製摘要" title="資產狀態" on_close={on_close} />
      <div className="mt-4 space-y-4">
        <div className="space-y-1">
          <p className="text-sm text-slate-300">交易與收支期間</p>
          <Segmented
            options={PERIODS}
            value={period}
            on_change={(v) => {
              set_period(v)
              set_status(null)
            }}
          />
        </div>
        <button
          type="button"
          onClick={copy}
          className="w-full rounded-lg bg-sky-600 py-2.5 font-medium hover:bg-sky-500 active:bg-sky-700"
        >
          複製
        </button>
        {status && (
          <p className={`text-center text-sm ${status === '已複製' ? 'text-emerald-400' : 'text-rose-400'}`}>{status}</p>
        )}
        {/* Raw text exactly as copied; masked while amounts are hidden */}
        {hide ? (
          <p className="py-6 text-center text-sm text-slate-500">金額隱藏中，按右上角「顯示」後可預覽</p>
        ) : (
          <pre className="overflow-x-auto rounded-lg bg-slate-950 p-3 text-xs leading-relaxed text-slate-300">{text}</pre>
        )}
      </div>
    </Sheet>
  )
}
