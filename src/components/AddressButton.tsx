import { shortAddr } from '@/lib/format'
import { useLabels } from '@/context/labels-context'

interface Props {
  address: string
  onSelect: (address: string) => void
  active?: boolean
}

export function AddressButton({ address, onSelect, active }: Props) {
  const { getLabel } = useLabels()
  const label = getLabel(address)
  return (
    <button
      type="button"
      onClick={() => onSelect(address)}
      title={label ? `${label} (${address})` : address}
      className={`whitespace-nowrap rounded-md px-1 py-0.5 text-[11px] transition-colors md:px-1.5 md:text-xs hover:bg-[var(--surface-strong)] hover:text-[var(--accent-hover)] ${
        label ? 'font-semibold' : 'mono'
      } ${active ? 'bg-[var(--surface-strong)] text-[var(--accent)]' : 'text-[var(--ink-2)]'}`}
    >
      {label ?? shortAddr(address)}
    </button>
  )
}
