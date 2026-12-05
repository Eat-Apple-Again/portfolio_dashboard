import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'

const INPUT_CLASS =
  'w-full rounded-lg bg-slate-800 px-3 py-2 text-base outline-none focus:ring-2 focus:ring-sky-500 disabled:opacity-50 sm:text-sm'

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm text-slate-300">{label}</span>
      {children}
      {hint && <span className="block text-xs text-slate-500">{hint}</span>}
    </label>
  )
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      type="text"
      autoComplete="off"
      spellCheck={false}
      {...props}
      className={props.className ? `${INPUT_CLASS} ${props.className}` : INPUT_CLASS}
    />
  )
}

export function NumberInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <TextInput inputMode="decimal" {...props} />
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={INPUT_CLASS} />
}

export function Segmented<T extends string>({
  options,
  value,
  on_change,
}: {
  options: { value: T; label: string }[]
  value: T
  on_change: (v: T) => void
}) {
  return (
    <div className="flex rounded-lg bg-slate-800 p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => on_change(o.value)}
          className={`flex-1 rounded-md py-1.5 text-sm ${
            value === o.value ? 'bg-slate-600 font-medium text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export const CALC_BOX = 'rounded-lg border border-slate-700 px-3 py-2 text-sm tabular-nums'
export const CALC_INPUT = 'w-36 text-right'

/** One line of the vertical calculation: sign, label, value */
export function CalcRow({
  sign,
  label,
  sub,
  strong = false,
  children,
}: {
  sign: string
  label: string
  sub?: string
  strong?: boolean
  children: ReactNode
}) {
  return (
    <label className="flex items-center gap-2 py-1">
      <span className="w-3 shrink-0 text-center text-slate-500">{sign}</span>
      <span className="min-w-0 flex-1">
        <span className={strong ? 'font-medium text-slate-100' : 'text-slate-300'}>{label}</span>
        {sub && <span className="block text-xs text-slate-500">{sub}</span>}
      </span>
      <span className="shrink-0 text-right">{children}</span>
    </label>
  )
}
