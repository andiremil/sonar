export type MarketTab = 'tokens' | 'traders'

/** Switches the left panel between tokens and the wallets trading them. */
export function TableTabs({ value, onChange }: { value: MarketTab; onChange: (v: MarketTab) => void }) {
  return (
    <div className="flex gap-0.5" role="tablist" aria-label="Markets view">
      {(['tokens', 'traders'] as const).map((id) => (
        <button
          key={id}
          role="tab"
          aria-selected={value === id}
          onClick={() => onChange(id)}
          className={`display h-7 rounded-md px-2.5 text-sm font-semibold capitalize transition-colors ${
            value === id ? 'bg-[var(--surface-strong)] text-[var(--ink)]' : 'text-[var(--subtle)] hover:text-[var(--ink)]'
          }`}
        >
          {id}
        </button>
      ))}
    </div>
  )
}
