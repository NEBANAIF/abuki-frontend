import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchRevenueBreakdown } from '../../api/dashboard.js';
import { extractErrorMessage } from '../../api/client.js';
import { useBranchScope } from '../../branch/BranchContext.jsx';
import Icon from '../../components/Icon.jsx';
import { formatMoney, formatIsoDate, toLocalIsoDate } from '../../utils/format.js';

const num = (v) => Number(v ?? 0);

/**
 * A small strip above the sales list: today's revenue in one line, and - when opened - everything sold today with
 * its quantity and amount and the sum of it all. Same calculation as the Dashboard's Revenue (sales minus customer
 * refunds, voided sales left out), so the two always agree. Shown only to roles that may see revenue.
 *
 * refreshToken: changes whenever the sales list below reloads (a sale was made, voided, moved...), so this follows it.
 */
export default function TodayRevenue({ refreshToken }) {
  const { scopeParams } = useBranchScope();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const today = toLocalIsoDate(new Date());

  const load = useCallback(() => {
    fetchRevenueBreakdown({ ...scopeParams, from: today, to: today })
      .then((res) => { setData(res); setError(''); })
      .catch((err) => setError(extractErrorMessage(err)));
  }, [scopeParams.scope, scopeParams.branchId, today]);

  useEffect(() => { load(); }, [load, refreshToken]);

  const products = data ? data.products : [];
  const totalQty = products.reduce((s, p) => s + p.quantity, 0);
  const totalSold = products.reduce((s, p) => s + num(p.amount), 0);
  const totalRefunded = products.reduce((s, p) => s + num(p.refunded), 0);

  return (
    <div className="mb-4 rounded-xl border border-cream-300 bg-cream-50">
      <button
        type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left"
      >
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">Today</span>
          <span className="text-sm text-ink-500">Revenue</span>
          <span className="text-base font-semibold tabular text-ink-900">{data ? formatMoney(data.revenue) : '…'}</span>
          {data && <span className="text-xs text-ink-400">{data.salesCount} {data.salesCount === 1 ? 'sale' : 'sales'}</span>}
        </span>
        <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-sage-600">
          {open ? 'Hide details' : 'Details'}
          <Icon name={open ? 'chevronDown' : 'chevronRight'} size={14} />
        </span>
      </button>

      {open && (
        <div className="border-t border-cream-200 px-3 py-3">
          {error && <p className="text-sm text-red-600">{error}</p>}
          {data && (
            <>
              <p className="mb-2 text-xs text-ink-400">{formatIsoDate(today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>

              {products.length === 0 ? (
                <p className="text-sm text-ink-500">Nothing sold yet today.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[360px] text-sm">
                    <thead>
                      <tr className="border-b border-cream-200 text-left text-xs uppercase text-ink-400">
                        <th className="py-1.5 pr-3 font-medium">Product</th>
                        <th className="py-1.5 pr-3 text-right font-medium">Qty</th>
                        <th className="py-1.5 pr-3 text-right font-medium">Sold for</th>
                        {totalRefunded > 0 && <th className="py-1.5 text-right font-medium">Refunded</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {products.map((p) => (
                        <tr key={p.productId} className="border-b border-cream-200 last:border-0">
                          <td className="py-1.5 pr-3">{p.name}{p.sku && <span className="ml-1.5 text-xs text-ink-400">{p.sku}</span>}</td>
                          <td className="py-1.5 pr-3 text-right tabular">{p.quantity}</td>
                          <td className="py-1.5 pr-3 text-right tabular">{formatMoney(p.amount)}</td>
                          {totalRefunded > 0 && <td className="py-1.5 text-right tabular text-amber-700">{num(p.refunded) > 0 ? formatMoney(p.refunded) : '—'}</td>}
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-cream-300 font-semibold text-ink-900">
                        <td className="py-1.5 pr-3">Total (addition of all sold)</td>
                        <td className="py-1.5 pr-3 text-right tabular">{totalQty}</td>
                        <td className="py-1.5 pr-3 text-right tabular">{formatMoney(totalSold)}</td>
                        {totalRefunded > 0 && <td className="py-1.5 text-right tabular text-amber-700">{formatMoney(totalRefunded)}</td>}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              <dl className="mt-3 space-y-1 border-t border-cream-200 pt-2 text-sm">
                <div className="flex justify-between gap-3"><dt className="text-ink-500">Products sold</dt><dd className="tabular">{formatMoney(data.itemsTotal)}</dd></div>
                {num(data.discounts) > 0 && <div className="flex justify-between gap-3"><dt className="text-ink-500">− Discounts</dt><dd className="tabular">{formatMoney(data.discounts)}</dd></div>}
                {num(data.refunds) > 0 && <div className="flex justify-between gap-3"><dt className="text-ink-500">− Refunds to customers</dt><dd className="tabular">{formatMoney(data.refunds)}</dd></div>}
                <div className="flex justify-between gap-3 font-semibold text-ink-900"><dt>= Today's revenue</dt><dd className="tabular">{formatMoney(data.revenue)}</dd></div>
                {data.voidedCount > 0 && (
                  <div className="flex justify-between gap-3 text-xs text-amber-700">
                    <dt>Voided today, not counted ({data.voidedCount})</dt><dd className="tabular">{formatMoney(data.voidedTotal)}</dd>
                  </div>
                )}
              </dl>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <button type="button" onClick={load} className="text-xs font-medium text-sage-600 hover:underline">Refresh</button>
                <Link to={`/dashboard/revenue?from=${today}&to=${today}`} className="text-xs font-medium text-sage-600 hover:underline">Open the full revenue page</Link>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
