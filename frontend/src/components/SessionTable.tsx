import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Session } from '../lib/api'
import { duration, num, visitorLabel } from '../lib/format'
import { Badge, cx, ErrorBadge, OutcomeBadge, Skeleton } from './ui'

export type SortKey = 'session_id' | 'product_pages' | 'product_time_sec' | 'probability'

export default function SessionTable({ items, loading, sort, order, onSort, onOpen, total, offset, limit, onPage, empty, showSplit }: {
  items: Session[]; loading: boolean; sort: SortKey; order: 'asc' | 'desc'; onSort: (k: SortKey) => void; onOpen: (id: string) => void
  total: number; offset: number; limit: number; onPage: (offset: number) => void; empty: ReactNode; showSplit?: boolean
}) {
  const Th = ({ k, children, className }: { k?: SortKey; children: ReactNode; className?: string }) => (
    <th className={cx('px-4 py-2.5 font-medium', className)}>
      {k ? (
        <button onClick={() => onSort(k)} className={cx('inline-flex items-center gap-1 hover:text-ink', sort === k && 'text-ink')}>
          {children}{sort === k && (order === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
        </button>
      ) : children}
    </th>
  )
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-y border-line bg-subtle/70 text-left text-xs text-muted">
            <Th k="session_id">Session</Th><Th k="product_pages">Pages</Th><Th k="product_time_sec">Time on products</Th><Th>Visitor</Th>
            <Th>Actual</Th><Th>Predicted</Th><Th k="probability">Probability</Th><Th>Result</Th>
          </tr></thead>
          <tbody className={cx('transition-opacity', loading && items.length > 0 && 'opacity-50')}>
            {loading && !items.length ? Array.from({ length: 6 }).map((_, i) => <tr key={i}><td colSpan={8} className="px-4 py-2"><Skeleton className="h-8" /></td></tr>)
              : items.map(s => (
                <tr key={s.session_id} onClick={() => onOpen(s.session_id)} tabIndex={0} onKeyDown={e => e.key === 'Enter' && onOpen(s.session_id)}
                  className="cursor-pointer border-b border-line/70 transition-colors hover:bg-brand-50/40 focus:bg-brand-50/40 focus:outline-none">
                  <td className="px-4 py-3 font-medium text-brand-700">{s.session_id}{showSplit && s.split !== 'test' && <Badge tone="warn" className="ml-2">{s.split}</Badge>}</td>
                  <td className="tabular px-4 py-3">{num(s.product_pages)}</td>
                  <td className="tabular px-4 py-3">{duration(s.product_time_sec)}</td>
                  <td className="px-4 py-3 text-muted">{visitorLabel(s.visitor_type)}</td>
                  <td className="px-4 py-3"><OutcomeBadge value={s.actual} /></td>
                  <td className="px-4 py-3"><OutcomeBadge value={s.predicted} /></td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 w-14 rounded-full bg-subtle-2"><div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min(100, s.probability * 200)}%` }} /></div>
                      <span className="tabular font-semibold">{(s.probability * 100).toFixed(1)}%</span>
                    </div>
                  </td>
                  <td className="px-4 py-3"><ErrorBadge type={s.error_type} /></td>
                </tr>
              ))}
          </tbody>
        </table>
        {!loading && !items.length && empty}
      </div>
      {total > 0 && (
        <div className="flex items-center justify-between px-5 py-3 text-xs text-muted">
          <span className="tabular">Showing {num(offset + 1)}–{num(Math.min(offset + limit, total))} of {num(total)}</span>
          <div className="flex gap-1">
            <button disabled={offset === 0} onClick={() => onPage(Math.max(0, offset - limit))} className="grid size-8 place-items-center rounded-lg border border-line bg-surface hover:bg-subtle disabled:opacity-40" aria-label="Previous page"><ChevronLeft className="size-4" /></button>
            <button disabled={offset + limit >= total} onClick={() => onPage(offset + limit)} className="grid size-8 place-items-center rounded-lg border border-line bg-surface hover:bg-subtle disabled:opacity-40" aria-label="Next page"><ChevronRight className="size-4" /></button>
          </div>
        </div>
      )}
      <p className="px-5 pb-4 text-[11px] text-faint">Probability bar scale: 0–50%.</p>
    </div>
  )
}
