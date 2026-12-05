import React from 'react';
import Icon from '../../components/Icon.jsx';
import { formatDateTime } from '../../utils/format.js';

/** One line of the warehouse log. Quantities and who/when only - there is nothing priced here. */
export default function EntryCard({ entry, canSettle, onSettle }) {
  const receive = entry.type === 'RECEIVE';
  const open = entry.status === 'OPEN';
  // A request the admin has not approved yet (or rejected) has moved no stock - say so, for received and given-out alike.
  const pending = entry.status === 'PENDING';
  const rejected = entry.status === 'REJECTED';
  return (
    <li className="rounded-2xl border bg-cream-50 p-3.5 shadow-xs" style={{ borderColor: 'var(--card-border)' }}>
      <div className="flex items-start gap-3">
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${receive ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}
          aria-hidden="true"
        >
          <Icon name={receive ? 'trendUp' : 'trendDown'} size={20} strokeWidth={2.2} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold text-ink-900">{entry.productName}</p>
              <p className="text-xs text-ink-400">{entry.sku} · {entry.branchName}</p>
            </div>
            <p className="shrink-0 text-right">
              <span className={`text-xl font-bold tabular ${receive ? 'text-green-700' : 'text-amber-700'}`}>{receive ? '+' : '−'}{entry.quantity}</span>
              <span className="ml-1 text-xs text-ink-400">{entry.unit}</span>
            </p>
          </div>
          {!receive && entry.recipientName && <p className="mt-1 text-sm font-medium text-ink-800">Given to {entry.recipientName}</p>}
          {entry.note && <p className="mt-1 text-sm text-ink-600">{entry.note}</p>}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-ink-400">{formatDateTime(entry.createdAt)} · {entry.createdByName}</p>
            {(pending || rejected) && (
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${rejected ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`}>
                {rejected ? 'Rejected' : 'Waiting for approval'}
              </span>
            )}
            {!receive && !pending && !rejected && (
              open ? (
                canSettle ? (
                  <button type="button" onClick={() => onSettle(entry)} className="btn btn-primary btn-sm">
                    Settle ({entry.unsettledQuantity} left)
                  </button>
                ) : (
                  <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">Waiting for admin</span>
                )
              ) : (
                <span className="rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-800">Settled</span>
              )
            )}
          </div>
        </div>
      </div>
    </li>
  );
}
