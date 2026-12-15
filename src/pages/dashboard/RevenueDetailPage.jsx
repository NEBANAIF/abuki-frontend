import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fetchRevenueBreakdown } from '../../api/dashboard.js';
import { extractErrorMessage } from '../../api/client.js';
import { useBranchScope } from '../../branch/BranchContext.jsx';
import { useAuth } from '../../auth/AuthContext.jsx';
import LoadingState from '../../components/LoadingState.jsx';
import ErrorState from '../../components/ErrorState.jsx';
import EmptyState from '../../components/EmptyState.jsx';
import Icon from '../../components/Icon.jsx';
import DateRangeFilter from '../../components/DateRangeFilter.jsx';
import { DATE_PRESETS, presetKeyFor } from '../../utils/dateRange.js';
import { formatMoney, formatIsoDate, parseIsoDate, daysInRange, toLocalIsoDate } from '../../utils/format.js';

const DAY_FMT = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' };
const SHORT_FMT = { day: 'numeric', month: 'short', year: 'numeric' };

const num = (v) => Number(v ?? 0);

/** Monday of the week a 'YYYY-MM-DD' day falls in (weeks start on Monday, as everywhere else in the app). */
function weekStart(iso) {
  const d = parseIsoDate(iso);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return toLocalIsoDate(d);
}

function addDays(iso, n) {
  const d = parseIsoDate(iso);
  d.setDate(d.getDate() + n);
  return toLocalIsoDate(d);
}

function monthStart(iso) { return `${iso.slice(0, 7)}-01`; }

function monthEnd(iso) {
  const d = parseIsoDate(monthStart(iso));
  return toLocalIsoDate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

/**
 * Folds the per-day rows of the server into days, weeks or months. The first and last group are cut to the chosen
 * period, so "This week" shown on a Wednesday says Mon-Wed, and the dates always match what was asked for.
 */
function groupRows(days, mode, from, to) {
  const groups = new Map();
  for (const day of days) {
    let start = day.date;
    let end = day.date;
    if (mode === 'week') { start = weekStart(day.date); end = addDays(start, 6); }
    if (mode === 'month') { start = monthStart(day.date); end = monthEnd(day.date); }
    const key = start;
    if (!groups.has(key)) {
      groups.set(key, {
        key, from: start < from ? from : start, to: end > to ? to : end,
        salesCount: 0, itemsTotal: 0, discounts: 0, salesTotal: 0, refunds: 0, revenue: 0,
        voidedCount: 0, voidedTotal: 0, activeDays: 0, products: new Map(), voidedProducts: new Map(),
      });
    }
    const g = groups.get(key);
    g.salesCount += day.salesCount;
    g.itemsTotal += num(day.itemsTotal);
    g.discounts += num(day.discounts);
    g.salesTotal += num(day.salesTotal);
    g.refunds += num(day.refunds);
    g.revenue += num(day.revenue);
    g.voidedCount += day.voidedCount;
    g.voidedTotal += num(day.voidedTotal);
    g.activeDays += 1;
    mergeProducts(g.products, day.products);
    mergeProducts(g.voidedProducts, day.voidedProducts);
  }
  return [...groups.values()]
    .sort((a, b) => (a.key < b.key ? 1 : -1)) // newest first
    .map((g) => ({
      ...g,
      products: [...g.products.values()].sort((a, b) => b.net - a.net),
      voidedProducts: [...g.voidedProducts.values()].sort((a, b) => b.amount - a.amount),
      itemsSold: [...g.products.values()].reduce((s, p) => s + p.quantity, 0),
    }));
}

function mergeProducts(target, lines) {
  for (const p of lines) {
    const cur = target.get(p.productId) || {
      productId: p.productId, name: p.name, sku: p.sku, quantity: 0, amount: 0, refundedQuantity: 0, refunded: 0, net: 0,
    };
    cur.quantity += p.quantity;
    cur.amount += num(p.amount);
    cur.refundedQuantity += p.refundedQuantity;
    cur.refunded += num(p.refunded);
    cur.net += num(p.net);
    target.set(p.productId, cur);
  }
}

function groupLabel(g, mode) {
  if (mode === 'day') return formatIsoDate(g.from, DAY_FMT);
  const range = g.from === g.to ? formatIsoDate(g.from, DAY_FMT) : `${formatIsoDate(g.from, SHORT_FMT)} – ${formatIsoDate(g.to, SHORT_FMT)}`;
  if (mode === 'month') return { title: parseIsoDate(g.key).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), range };
  return { title: 'Week', range };
}

export default function RevenueDetailPage() {
  const { scopeParams } = useBranchScope();
  const { hasPermission } = useAuth();
  const [params, setParams] = useSearchParams();
  const today = toLocalIsoDate(new Date());
  const from = params.get('from') || today;
  const to = params.get('to') || from;
  const [mode, setMode] = useState('day'); // day | week | month
  const [data, setData] = useState(null);
  const [state, setState] = useState('loading');
  const [error, setError] = useState(null);
  const [open, setOpen] = useState({});

  const load = useCallback(() => {
    setState('loading');
    fetchRevenueBreakdown({ ...scopeParams, from, to })
      .then((res) => { setData(res); setState('ready'); })
      .catch((err) => { setError(extractErrorMessage(err)); setState('error'); });
  }, [scopeParams.scope, scopeParams.branchId, from, to]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setOpen({}); }, [mode, from, to]);

  const rows = useMemo(() => (data ? groupRows(data.days, mode, from, to) : []), [data, mode, from, to]);

  if (!hasPermission('DASHBOARD_REVENUE')) {
    return <div className="alert alert-info">Your role does not include the revenue figures.</div>;
  }

  const dayCount = daysInRange(from, to);
  const presetKey = presetKeyFor(from, to, false);
  const periodName = from === to ? 'Day' : (DATE_PRESETS.find(([k]) => k === presetKey)?.[1] || 'Date range');
  const periodDates = from === to
    ? formatIsoDate(from, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    : `${formatIsoDate(from, SHORT_FMT)} – ${formatIsoDate(to, SHORT_FMT)}`;

  function changePeriod(r) {
    if (!r.from || !r.to) return;
    setParams({ from: r.from, to: r.to }, { replace: true });
  }

  const averageSale = data && data.salesCount > 0 ? num(data.salesTotal) / data.salesCount : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <Link to="/dashboard" className="mb-1 inline-flex items-center gap-1 text-xs font-medium text-sage-600 hover:underline">
            <Icon name="chevronLeft" size={14} /> Dashboard
          </Link>
          <h1 className="page-title">Revenue</h1>
          <p className="page-subtitle">
            <span className="font-semibold text-ink-800">{periodName}</span> · {periodDates}
            {dayCount > 1 ? ` · ${dayCount} days` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DateRangeFilter from={from} to={to} allowAll={false} maxDate={today} dateLabel="Revenue" onChange={changePeriod} />
          <button type="button" onClick={load} className="btn-icon border border-cream-300 bg-cream-50" aria-label="Refresh" title="Refresh">
            <Icon name="refresh" size={16} className={state === 'loading' ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {state === 'loading' && !data && <LoadingState label="Loading revenue..." />}
      {state === 'error' && <ErrorState message={error} onRetry={load} />}

      {data && state !== 'error' && (
        <>
          {/* The calculation, step by step */}
          <div className="card card-pad">
            <h2 className="section-title">How this revenue is calculated</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-600">Products sold <span className="text-ink-400">({data.salesCount} {data.salesCount === 1 ? 'sale' : 'sales'})</span></dt>
                <dd className="tabular">{formatMoney(data.itemsTotal)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-600">− Discounts given</dt>
                <dd className="tabular">{formatMoney(data.discounts)}</dd>
              </div>
              <div className="flex justify-between gap-3 border-t border-cream-200 pt-2">
                <dt className="font-medium text-ink-800">= Sales total</dt>
                <dd className="tabular font-medium">{formatMoney(data.salesTotal)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-600">− Refunds to customers (returns)</dt>
                <dd className="tabular">{formatMoney(data.refunds)}</dd>
              </div>
              <div className="flex justify-between gap-3 border-t border-cream-300 pt-2 text-base font-semibold text-ink-900">
                <dt>= Revenue</dt>
                <dd className="tabular">{formatMoney(data.revenue)}</dd>
              </div>
            </dl>
            {data.voidedCount > 0 && (
              <div className="mt-3 flex justify-between gap-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                <span>Voided sales, not counted in revenue <span className="text-amber-700/70">({data.voidedCount} {data.voidedCount === 1 ? 'sale' : 'sales'})</span></span>
                <span className="tabular font-medium">{formatMoney(data.voidedTotal)}</span>
              </div>
            )}
            <p className="mt-3 text-xs text-ink-400">
              Revenue counts only completed sales dated {from === to ? 'on this day' : 'within these dates'}; voided sales are shown separately above and are not part of the total.
              A refund is taken off on the day the customer returned the goods. Average sale: {formatMoney(averageSale)}.
            </p>
          </div>

          {/* By date */}
          <div className="card">
            <div className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <h2 className="section-title">Revenue by date, with the products sold</h2>
              {from !== to && (
                <div className="inline-flex rounded-lg border border-cream-300 bg-cream-50 p-0.5 text-xs font-medium" role="group" aria-label="Group by">
                  {[['day', 'By day'], ['week', 'By week'], ['month', 'By month']].map(([key, label]) => (
                    <button
                      key={key} type="button" onClick={() => setMode(key)} aria-pressed={mode === key}
                      className={`rounded-md px-3 py-1.5 ${mode === key ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-800'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {rows.length === 0 ? (
              <EmptyState title="No revenue in this period" description="No sales, refunds or voided sales fall on these dates." icon="finance" compact />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-sm">
                  <thead>
                    <tr className="border-y border-cream-200 text-left text-xs uppercase text-ink-400">
                      <th className="py-2 pl-4 pr-2 font-medium sm:pl-5">{mode === 'day' ? 'Date' : mode === 'week' ? 'Week' : 'Month'}</th>
                      <th className="px-2 py-2 text-right font-medium">Sales</th>
                      <th className="px-2 py-2 text-right font-medium">Items sold</th>
                      <th className="px-2 py-2 text-right font-medium">Discounts</th>
                      <th className="px-2 py-2 text-right font-medium">Refunds</th>
                      <th className="px-2 py-2 text-right font-medium">Voided</th>
                      <th className="py-2 pl-2 pr-4 text-right font-medium sm:pr-5">Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((g) => {
                      const label = groupLabel(g, mode);
                      const isOpen = !!open[g.key];
                      return (
                        <React.Fragment key={g.key}>
                          <tr
                            className="cursor-pointer border-b border-cream-200 hover:bg-cream-50"
                            onClick={() => setOpen((o) => ({ ...o, [g.key]: !o[g.key] }))}
                          >
                            <td className="py-2.5 pl-4 pr-2 sm:pl-5">
                              <button
                                type="button" aria-expanded={isOpen}
                                className="flex items-center gap-1.5 text-left font-medium text-ink-900"
                                onClick={(e) => { e.stopPropagation(); setOpen((o) => ({ ...o, [g.key]: !o[g.key] })); }}
                              >
                                <Icon name={isOpen ? 'chevronDown' : 'chevronRight'} size={14} />
                                {typeof label === 'string' ? label : (
                                  <span>{label.title}<span className="block text-xs font-normal text-ink-400">{label.range}</span></span>
                                )}
                              </button>
                            </td>
                            <td className="px-2 py-2.5 text-right tabular">{g.salesCount}</td>
                            <td className="px-2 py-2.5 text-right tabular">{g.itemsSold}</td>
                            <td className="px-2 py-2.5 text-right tabular">{g.discounts > 0 ? formatMoney(g.discounts) : '—'}</td>
                            <td className="px-2 py-2.5 text-right tabular">{g.refunds > 0 ? formatMoney(g.refunds) : '—'}</td>
                            <td className="px-2 py-2.5 text-right tabular text-amber-700">{g.voidedCount > 0 ? `${formatMoney(g.voidedTotal)} (${g.voidedCount})` : '—'}</td>
                            <td className="py-2.5 pl-2 pr-4 text-right font-semibold tabular sm:pr-5">{formatMoney(g.revenue)}</td>
                          </tr>
                          {isOpen && (
                            <tr className="border-b border-cream-200 bg-cream-50">
                              <td colSpan={7} className="space-y-3 px-4 py-3 sm:px-5">
                                {g.products.length > 0 && <ProductTable products={g.products} />}
                                {g.voidedProducts.length > 0 && (
                                  <div>
                                    <p className="mb-1 text-xs font-semibold uppercase text-amber-700">Voided sales (not counted)</p>
                                    <ProductTable products={g.voidedProducts} voided />
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="font-semibold text-ink-900">
                      <td className="py-2.5 pl-4 pr-2 sm:pl-5">Total</td>
                      <td className="px-2 py-2.5 text-right tabular">{data.salesCount}</td>
                      <td className="px-2 py-2.5 text-right tabular">{rows.reduce((s, g) => s + g.itemsSold, 0)}</td>
                      <td className="px-2 py-2.5 text-right tabular">{num(data.discounts) > 0 ? formatMoney(data.discounts) : '—'}</td>
                      <td className="px-2 py-2.5 text-right tabular">{num(data.refunds) > 0 ? formatMoney(data.refunds) : '—'}</td>
                      <td className="px-2 py-2.5 text-right tabular text-amber-700">{data.voidedCount > 0 ? `${formatMoney(data.voidedTotal)} (${data.voidedCount})` : '—'}</td>
                      <td className="py-2.5 pl-2 pr-4 text-right tabular sm:pr-5">{formatMoney(data.revenue)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
            {rows.length > 0 && <p className="px-4 pb-4 pt-2 text-xs text-ink-400 sm:px-5">Tap a row to see the products sold. Dates with no sales are not listed.</p>}
          </div>

          {/* By product, whole period */}
          {data.products.length > 0 && (
            <div className="card card-pad">
              <h2 className="section-title">Revenue by product · {periodDates}</h2>
              <div className="mt-3">
                <ProductTable products={data.products} showShare totalRevenue={num(data.revenue)} />
              </div>
            </div>
          )}

          {data.voidedProducts.length > 0 && (
            <div className="card card-pad">
              <h2 className="section-title">Voided sales by product · not counted in revenue</h2>
              <div className="mt-3">
                <ProductTable products={data.voidedProducts} voided />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ProductTable({ products, showShare = false, totalRevenue = 0, voided = false }) {
  const anyRefund = !voided && products.some((p) => p.refundedQuantity > 0 || num(p.refunded) > 0);
  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <table className="w-full min-w-[420px] text-sm">
        <thead>
          <tr className="border-b border-cream-200 text-left text-xs uppercase text-ink-400">
            <th className="py-1.5 pr-3 font-medium">Product</th>
            <th className="py-1.5 pr-3 text-right font-medium">Qty sold</th>
            <th className="py-1.5 pr-3 text-right font-medium">Sold for</th>
            {anyRefund && <th className="py-1.5 pr-3 text-right font-medium">Refunded</th>}
            {!voided && <th className="py-1.5 pr-3 text-right font-medium">Revenue</th>}
            {showShare && <th className="py-1.5 text-right font-medium">Share</th>}
          </tr>
        </thead>
        <tbody>
          {products.map((p) => (
            <tr key={p.productId} className="border-b border-cream-200 last:border-0">
              <td className="py-1.5 pr-3">
                {p.name}
                {p.sku && <span className="ml-1.5 text-xs text-ink-400">{p.sku}</span>}
              </td>
              <td className="py-1.5 pr-3 text-right tabular">{p.quantity}</td>
              <td className="py-1.5 pr-3 text-right tabular">{formatMoney(p.amount)}</td>
              {anyRefund && (
                <td className="py-1.5 pr-3 text-right tabular text-amber-700">
                  {p.refundedQuantity > 0 || num(p.refunded) > 0 ? `${formatMoney(p.refunded)} (${p.refundedQuantity})` : '—'}
                </td>
              )}
              {!voided && <td className="py-1.5 pr-3 text-right font-medium tabular">{formatMoney(p.net)}</td>}
              {showShare && (
                <td className="py-1.5 text-right tabular text-ink-500">
                  {totalRevenue > 0 ? `${((num(p.net) / totalRevenue) * 100).toFixed(1)}%` : '—'}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
