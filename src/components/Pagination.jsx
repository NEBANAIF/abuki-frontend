import React from 'react';
import Icon from './Icon.jsx';

/** The page numbers to show: first, last, and a window around the current page, with gaps as null. */
function pageWindow(page, totalPages) {
  const wanted = new Set([0, totalPages - 1, page - 1, page, page + 1]);
  if (page <= 2) { wanted.add(1); wanted.add(2); wanted.add(3); }
  if (page >= totalPages - 3) { wanted.add(totalPages - 2); wanted.add(totalPages - 3); wanted.add(totalPages - 4); }
  const sorted = [...wanted].filter((n) => n >= 0 && n < totalPages).sort((a, b) => a - b);
  const out = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) out.push(null);
    out.push(n);
  });
  return out;
}

/**
 * Matches the backend's PageResponse shape ({ page, totalPages, totalElements, last }).
 *
 * Simple form (everywhere by default): "N total", Prev / Page x of y / Next, hidden when there is only one page.
 * Full form, switched on by passing pageSize and onPageSizeChange: "Showing a-b of N", a rows-per-page choice,
 * first / previous / numbered pages / next / last. It stays visible with a single page so the choice is always there.
 */
export default function Pagination({
  page, totalPages, totalElements, onPageChange,
  pageSize, onPageSizeChange, pageSizeOptions = [25, 50, 100],
}) {
  const full = Boolean(pageSize && onPageSizeChange);

  if (!full) {
    if (totalPages <= 1) return null;
    return (
      <div className="mt-3 flex flex-col items-center justify-between gap-2 border-t border-cream-200 pt-3 text-sm text-ink-500 sm:flex-row">
        <span className="tabular">
          <span className="font-medium text-ink-700">{totalElements}</span> total
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onPageChange(page - 1)}
            disabled={page <= 0}
            className="btn btn-secondary btn-sm"
            aria-label="Previous page"
          >
            <Icon name="chevronLeft" size={14} />
            <span className="hidden sm:inline">Prev</span>
          </button>
          <span className="px-2 text-sm tabular text-ink-600">
            Page <span className="font-medium text-ink-900">{page + 1}</span> of {totalPages}
          </span>
          <button
            type="button"
            onClick={() => onPageChange(page + 1)}
            disabled={page + 1 >= totalPages}
            className="btn btn-secondary btn-sm"
            aria-label="Next page"
          >
            <span className="hidden sm:inline">Next</span>
            <Icon name="chevronRight" size={14} />
          </button>
        </div>
      </div>
    );
  }

  if (!totalElements) return null;
  const first = page * pageSize + 1;
  const last = Math.min((page + 1) * pageSize, totalElements);
  const lastPage = Math.max(totalPages - 1, 0);
  const numBtn = 'min-w-[2rem] rounded-md px-2 py-1 text-sm tabular';

  return (
    <div className="mt-3 flex flex-col items-center justify-between gap-3 border-t border-cream-200 pt-3 text-sm text-ink-500 lg:flex-row">
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
        <span className="tabular">
          Showing <span className="font-medium text-ink-700">{first}–{last}</span> of{' '}
          <span className="font-medium text-ink-700">{totalElements}</span>
        </span>
        <label className="flex items-center gap-1.5">
          <span>Rows per page</span>
          <select
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="rounded-md border border-cream-300 bg-cream-50 px-2 py-1 text-sm text-ink-700"
          >
            {pageSizeOptions.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>

      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-1">
          <button type="button" onClick={() => onPageChange(0)} disabled={page <= 0}
            className="btn btn-secondary btn-sm" aria-label="First page" title="First page">
            <Icon name="chevronLeft" size={14} /><Icon name="chevronLeft" size={14} className="-ml-2.5" />
          </button>
          <button type="button" onClick={() => onPageChange(page - 1)} disabled={page <= 0}
            className="btn btn-secondary btn-sm" aria-label="Previous page">
            <Icon name="chevronLeft" size={14} />
            <span className="hidden sm:inline">Prev</span>
          </button>
          {pageWindow(page, totalPages).map((n, i) => (n === null ? (
            <span key={`gap-${i}`} className="px-1 text-ink-400">…</span>
          ) : (
            <button
              key={n} type="button" onClick={() => onPageChange(n)}
              aria-label={`Page ${n + 1}`} aria-current={n === page ? 'page' : undefined}
              className={`${numBtn} ${n === page ? 'bg-sage-600 font-semibold text-white' : 'text-ink-600 hover:bg-cream-100'}`}
            >
              {n + 1}
            </button>
          )))}
          <button type="button" onClick={() => onPageChange(page + 1)} disabled={page >= lastPage}
            className="btn btn-secondary btn-sm" aria-label="Next page">
            <span className="hidden sm:inline">Next</span>
            <Icon name="chevronRight" size={14} />
          </button>
          <button type="button" onClick={() => onPageChange(lastPage)} disabled={page >= lastPage}
            className="btn btn-secondary btn-sm" aria-label="Last page" title="Last page">
            <Icon name="chevronRight" size={14} /><Icon name="chevronRight" size={14} className="-ml-2.5" />
          </button>
        </div>
      )}
    </div>
  );
}
