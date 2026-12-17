import React, { useEffect, useState } from 'react';
import { searchSales, getSale, voidSale, approveSaleDate, rejectSaleDate, changeSaleDate } from '../../api/sales.js';
import { extractErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useBranchScope } from '../../branch/BranchContext.jsx';
import DataTable from '../../components/DataTable.jsx';
import LoadingState from '../../components/LoadingState.jsx';
import ErrorState from '../../components/ErrorState.jsx';
import Pagination from '../../components/Pagination.jsx';
import Badge from '../../components/Badge.jsx';
import Modal from '../../components/Modal.jsx';
import CustomerReturnDialog from './CustomerReturnDialog.jsx';
import ImportSalesDialog from './ImportSalesDialog.jsx';
import TodayRevenue from './TodayRevenue.jsx';
import { formatMoney, formatDateTime, toLocalIsoDate } from '../../utils/format.js';
import SearchInput from '../../components/SearchInput.jsx';
import ExportButton from '../../components/ExportButton.jsx';
import { fetchAllPages } from '../../utils/exporter.js';
import FilterBar, { FilterField } from '../../components/FilterBar.jsx';
import ElegantSelect from '../../components/ElegantSelect.jsx';
import ProductSelect from '../../components/ProductSelect.jsx';
import { dayStartIso, dayEndIso } from '../../utils/dateRange.js';

// Sales entered with a past date stand out: amber while they wait for an admin's approval, blue once approved.
const SALE_TONE = (r) => {
  if (r.status === 'CANCELLED') return null;
  if (r.dateApproval === 'PENDING') return { bg: '#fef3c7', bar: '#f59e0b' };
  if (r.dateApproval === 'APPROVED') return { bg: '#e0f2fe', bar: '#0ea5e9' };
  return null;
};

const COLUMNS = [
  { key: 'saleNumber', header: 'Sale #', render: (r) => <span className="font-medium text-ink-900">{r.saleNumber}</span> },
  { key: 'branchName', header: 'Branch' },
  { key: 'customerName', header: 'Customer', render: (r) => r.customerName || 'Walk-in' },
  { key: 'totalAmount', header: 'Total', render: (r) => formatMoney(r.totalAmount), className: 'text-right' },
  { key: 'remainingAmount', header: 'Owed', render: (r) => (r.remainingAmount > 0 ? formatMoney(r.remainingAmount) : '—'), className: 'text-right' },
  { key: 'paymentStatus', header: 'Payment', render: (r) => <Badge status={r.paymentStatus} /> },
  { key: 'status', header: 'Status', render: (r) => <Badge status={r.status} /> },
  { key: 'createdAt', header: 'Date', render: (r) => (
    <span>
      {formatDateTime(r.createdAt)}
      {r.dateApproval === 'PENDING' && r.status !== 'CANCELLED' && <span className="ml-2 rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-900">Past date · approve</span>}
      {r.dateApproval === 'APPROVED' && r.status !== 'CANCELLED' && <span className="ml-2 rounded bg-sky-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-sky-900">Past date</span>}
    </span>
  ) },
  { key: 'remark', header: 'Remark', render: (r) => r.remark || '—' },
];

const EXPORT_COLUMNS = [
  { header: 'Sale #', value: (r) => r.saleNumber },
  { header: 'Date', value: (r) => r.createdAt, type: 'datetime' },
  { header: 'Remark', value: (r) => r.remark || '' },
  { header: 'Branch', value: (r) => r.branchName },
  { header: 'Customer', value: (r) => r.customerName || 'Walk-in' },
  { header: 'Total', value: (r) => r.totalAmount, type: 'money', total: true },
  { header: 'Paid', value: (r) => r.paidAmount, type: 'money', total: true },
  { header: 'Owed', value: (r) => r.remainingAmount, type: 'money', total: true },
  { header: 'Payment status', value: (r) => r.paymentStatus },
  { header: 'Status', value: (r) => r.status },
];

export default function SalesHistoryPage() {
  const { hasPermission } = useAuth();
  const { scopeParams } = useBranchScope();
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [saleStatus, setSaleStatus] = useState('');
  const [product, setProduct] = useState(null);
  const [productBoxKey, setProductBoxKey] = useState(0); // remounts the product box so it empties when filters are cleared
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [selectedSale, setSelectedSale] = useState(null);
  const [detailStatus, setDetailStatus] = useState('idle');
  const [returnDialogOpen, setReturnDialogOpen] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [rejectDateOpen, setRejectDateOpen] = useState(false);
  const [dateEditOpen, setDateEditOpen] = useState(false);
  const [dateActionError, setDateActionError] = useState('');

  const load = () => {
    setStatus('loading');
    searchSales({
      ...scopeParams, search: search || undefined, page,
      fromAt: dayStartIso(from), toAt: dayEndIso(to),
      paymentStatus: paymentStatus || undefined, status: saleStatus || undefined, productId: product?.id,
    })
      .then((res) => { setData(res); setStatus('ready'); })
      .catch((err) => { setError(extractErrorMessage(err)); setStatus('error'); });
  };

  const rangeInvalid = Boolean(from && to && from > to);
  // Units customers have already returned (a return never edits the sale itself, so the detail shows them beside it).
  const returnedOf = (item) => (item.allocations || []).reduce((sum, al) => sum + (al.returnedQuantity || 0), 0);
  const returnedAmount = selectedSale ? selectedSale.items.reduce((sum, i) => sum + returnedOf(i) * i.unitPrice, 0) : 0;
  const anyReturned = selectedSale ? selectedSale.items.some((i) => returnedOf(i) > 0) : false;
  const filtersActive = Boolean(from || to || paymentStatus || saleStatus || product);
  const clearFilters = () => { setProductBoxKey((k) => k + 1); setPage(0); setFrom(''); setTo(''); setPaymentStatus(''); setSaleStatus(''); setProduct(null); };

  useEffect(() => { if (!rangeInvalid) load(); }, [page, scopeParams.scope, scopeParams.branchId, from, to, paymentStatus, saleStatus, product?.id]);
  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  // after approving, rejecting or moving a sale: show it as it is now, and refresh the list behind it
  const refreshSelected = (updated) => { setSelectedSale(updated); load(); };
  const approveDate = async () => {
    setDateActionError('');
    try { refreshSelected(await approveSaleDate(selectedSale.id)); } catch (err) { setDateActionError(extractErrorMessage(err)); }
  };

  const openSale = (row) => {
    setDetailStatus('loading');
    setSelectedSale(null);
    getSale(row.id)
      .then((sale) => { setSelectedSale(sale); setDetailStatus('ready'); })
      .catch((err) => { setError(extractErrorMessage(err)); setDetailStatus('error'); });
  };

  return (
    <div>
      <h1 className="page-title mb-4">Sales History</h1>

      {hasPermission('DASHBOARD_REVENUE') && <TodayRevenue refreshToken={data} />}

      <div className="card card-pad">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <SearchInput value={search} onChange={(v) => { setPage(0); setSearch(v); }} placeholder="Search sale #, customer or product…" />
 <div className="flex flex-wrap items-center gap-2">
          {hasPermission('POS_ACCESS') && hasPermission('DATA_IMPORT') && (
            <button type="button" onClick={() => setImportOpen(true)} className="btn btn-secondary btn-sm">
              Import sales
            </button>
          )}
          <ExportButton
            title="Sales History" columns={EXPORT_COLUMNS} scoped productFilter
            dateField="createdAt" dateLabel="Sale date"
            nameFields={['saleNumber', 'branchName', (r) => r.customerName || 'Walk-in']} nameLabel="Customer or sale number"
            initialFrom={from} initialTo={to} initialProduct={product}
            fetchRows={({ serverFrom, serverTo, scopeParams: sp, productId }) => fetchAllPages(searchSales, {
              ...sp, productId, from: serverFrom, to: serverTo,
              paymentStatus: paymentStatus || undefined, status: saleStatus || undefined, search: search || undefined,
            })}
          />
          </div>
        </div>

        <FilterBar
          from={from} to={to} dateLabel="Sale date"
          onDates={(r) => { setPage(0); setFrom(r.from); setTo(r.to); }}
          active={filtersActive} onClear={clearFilters}
        >
          <FilterField label="Payment">
            <ElegantSelect value={paymentStatus} onChange={(v) => { setPage(0); setPaymentStatus(v); }} ariaLabel="Filter by payment status" minWidth={140}>
              <option value="">All payments</option>
              <option value="PAID">Paid</option>
              <option value="PARTIAL">Partial</option>
              <option value="CREDIT">Credit (unpaid)</option>
            </ElegantSelect>
          </FilterField>
          <FilterField label="Status">
            <ElegantSelect value={saleStatus} onChange={(v) => { setPage(0); setSaleStatus(v); }} ariaLabel="Filter by sale status" minWidth={140}>
              <option value="">All sales</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Voided</option>
            </ElegantSelect>
          </FilterField>
          <FilterField label="Product" className="min-w-[200px] max-w-xs flex-1">
            <ProductSelect key={productBoxKey} value={product} onChange={(p) => { setPage(0); setProduct(p); }} placeholder="All products — type to pick one…" />
          </FilterField>
        </FilterBar>

        {status === 'loading' && <LoadingState />}
        {status === 'error' && <ErrorState message={error} onRetry={load} />}
        {status === 'ready' && (
          <>
            {data.content.some((r) => r.dateApproval && r.status !== 'CANCELLED') && (
              <p className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-500">
                <span className="flex items-center gap-1.5"><span className="inline-block h-3 w-3 rounded-sm bg-amber-300" /> Past-dated, waiting for approval</span>
                <span className="flex items-center gap-1.5"><span className="inline-block h-3 w-3 rounded-sm bg-sky-300" /> Past-dated, approved</span>
              </p>
            )}
            <DataTable columns={COLUMNS} rows={data.content} onRowClick={openSale} rowTone={SALE_TONE} emptyMessage="No sales found." />
            <div className="mt-3">
              <Pagination page={data.page} totalPages={data.totalPages} totalElements={data.totalElements} onPageChange={setPage} />
            </div>
          </>
        )}
      </div>

      <Modal open={!!selectedSale || detailStatus === 'loading'} title={selectedSale ? `Sale ${selectedSale.saleNumber}` : 'Loading...'} onClose={() => setSelectedSale(null)} wide>
        {detailStatus === 'loading' && <LoadingState />}
        {selectedSale && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              <Info label="Branch" value={selectedSale.branchName} />
              <Info label="Customer" value={selectedSale.customerName || 'Walk-in'} />
              <Info label="Cashier" value={selectedSale.createdByName} />
              <Info label="Status" value={<Badge status={selectedSale.paymentStatus} />} />
              <Info label="Date" value={formatDateTime(selectedSale.createdAt)} />
              {selectedSale.remark && <Info label="Remark" value={selectedSale.remark} />}
              {selectedSale.dateApproval && <Info label="Entered on" value={formatDateTime(selectedSale.recordedAt)} />}
            </div>

            {selectedSale.dateApproval === 'PENDING' && selectedSale.status === 'COMPLETED' && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                <p className="font-medium">Past-dated sale waiting for approval</p>
                <p className="text-xs">Dated {formatDateTime(selectedSale.createdAt)}, entered {formatDateTime(selectedSale.recordedAt)} by {selectedSale.createdByName}.</p>
                {hasPermission('SALE_DATE_APPROVE') && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" onClick={approveDate} className="btn btn-primary btn-sm">Approve date</button>
                    <button type="button" onClick={() => setRejectDateOpen(true)} className="btn btn-danger btn-sm">Reject (void sale)</button>
                  </div>
                )}
                {dateActionError && <p className="mt-2 text-xs text-red-600">{dateActionError}</p>}
              </div>
            )}

            {selectedSale.status === 'CANCELLED' && (
              <div className="rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm text-ink-600">
                <span className="font-medium text-ink-800">Voided.</span> {selectedSale.voidReason || 'No reason recorded.'}
              </div>
            )}

            <div className="-mx-1 overflow-x-auto px-1"><table className="w-full min-w-[420px] text-sm">
              <thead>
                <tr className="border-b border-cream-200 text-left text-xs uppercase text-ink-400">
                  <th className="py-1.5 pr-3 font-medium">Product</th>
                  <th className="py-1.5 pr-3 text-right font-medium">Qty</th>
                  {anyReturned && <th className="py-1.5 pr-3 text-right font-medium">Returned</th>}
                  <th className="py-1.5 pr-3 text-right font-medium">Price</th>
                  <th className="py-1.5 pr-3 text-right font-medium">Line Total</th>
                  {hasPermission('VIEW_PROFIT') && <th className="py-1.5 pr-3 text-right font-medium">COGS</th>}
                </tr>
              </thead>
              <tbody>
                {selectedSale.items.map((item) => (
                  <tr key={item.productId} className="border-b border-slate-50 last:border-0">
                    <td className="py-1.5 pr-3">
                      {item.productName}
                      {item.outsideQuantity > 0 && (
                        <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                          {item.outsideSeller ? `Bought outside · ${item.outsideSeller}` : 'Bought outside'}
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 pr-3 text-right">{item.quantity}</td>
                    {anyReturned && (
                      <td className="py-1.5 pr-3 text-right text-amber-700">
                        {returnedOf(item) > 0 ? `${returnedOf(item)} (${item.quantity - returnedOf(item)} left)` : '—'}
                      </td>
                    )}
                    <td className="py-1.5 pr-3 text-right">{formatMoney(item.unitPrice)}</td>
                    <td className="py-1.5 pr-3 text-right">{formatMoney(item.lineTotal)}</td>
                    {hasPermission('VIEW_PROFIT') && <td className="py-1.5 pr-3 text-right text-ink-400">{formatMoney(item.cogs)}</td>}
                  </tr>
                ))}
              </tbody>
            </table></div>

            <div className="flex flex-wrap justify-end gap-x-6 gap-y-1 border-t border-cream-200 pt-3 text-sm">
              <Totals label="Discount" value={selectedSale.discountAmount} />
              <Totals label="Total" value={selectedSale.totalAmount} strong />
              {anyReturned && <Totals label="Returned" value={returnedAmount} />}
              {anyReturned && <Totals label="Net after returns" value={selectedSale.totalAmount - returnedAmount} strong />}
              <Totals label="Paid" value={selectedSale.paidAmount} />
              <Totals label="Owed" value={selectedSale.remainingAmount} />
              {hasPermission('VIEW_PROFIT') && <Totals label="Gross Profit" value={selectedSale.grossProfit} strong />}
            </div>

            {selectedSale.status === 'COMPLETED' && (
              <div className="flex flex-wrap justify-end gap-2 border-t border-cream-200 pt-3">
                {hasPermission('SALE_EDIT_DATE') && (
                  <button onClick={() => setDateEditOpen(true)} className="btn btn-secondary btn-sm">
                    Change date
                  </button>
                )}
                {hasPermission('SALES_VOID') && (
                  <button onClick={() => setVoidOpen(true)} className="btn btn-danger btn-sm">
                    Void Sale
                  </button>
                )}
                {hasPermission('SALES_RETURN') && (
                  <button onClick={() => setReturnDialogOpen(true)} className="btn btn-secondary btn-sm">
                    Process Return
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      <ImportSalesDialog open={importOpen} onClose={() => setImportOpen(false)} onImported={load} />

      {returnDialogOpen && selectedSale && (
      <CustomerReturnDialog
          sale={selectedSale}
          onClose={() => setReturnDialogOpen(false)}
          onCompleted={() => { setReturnDialogOpen(false); setSelectedSale(null); load(); }}
        />
      )}

      {rejectDateOpen && selectedSale && (
        <RejectDateDialog
          sale={selectedSale}
          onClose={() => setRejectDateOpen(false)}
          onDone={(updated) => { setRejectDateOpen(false); refreshSelected(updated); }}
        />
      )}

      {dateEditOpen && selectedSale && (
        <ChangeSaleDateDialog
          sale={selectedSale}
          onClose={() => setDateEditOpen(false)}
          onDone={(updated) => { setDateEditOpen(false); refreshSelected(updated); }}
        />
      )}

      {voidOpen && selectedSale && (
        <VoidSaleDialog
          sale={selectedSale}
          onClose={() => setVoidOpen(false)}
          onVoided={() => { setVoidOpen(false); setSelectedSale(null); load(); }}
        />
      )}
    </div>
  );
}

function RejectDateDialog({ sale, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      onDone(await rejectSaleDate(sale.id, reason.trim()));
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open title={`Reject past date of ${sale.saleNumber}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm text-ink-500">
          Rejecting voids this sale: its stock goes back and its money is reversed. The sale stays in the list marked Cancelled,
          with your reason.
        </p>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-ink-500">Reason</span>
          <textarea required className="input min-h-[80px]" value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn btn-secondary btn-sm">Cancel</button>
          <button type="submit" disabled={saving || !reason.trim()} className="btn btn-danger btn-sm">{saving ? 'Rejecting...' : 'Reject and void'}</button>
        </div>
      </form>
    </Modal>
  );
}

function ChangeSaleDateDialog({ sale, onClose, onDone }) {
  const today = toLocalIsoDate(new Date());
  const [date, setDate] = useState(toLocalIsoDate(new Date(sale.createdAt)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      onDone(await changeSaleDate(sale.id, date));
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open title={`Change date of ${sale.saleNumber}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm text-ink-500">
          The sale, its payments, its loan, its stock movements and its ledger entries all move to the new day, so reports and
          history agree. The day it was really entered stays on record.
        </p>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-ink-500">Sale date</span>
          <input type="date" required className="input" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn btn-secondary btn-sm">Cancel</button>
          <button type="submit" disabled={saving || !date} className="btn btn-primary btn-sm">{saving ? 'Saving...' : 'Save date'}</button>
        </div>
      </form>
    </Modal>
  );
}

function VoidSaleDialog({ sale, onClose, onVoided }) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await voidSale(sale.id, reason.trim());
      onVoided();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open title={`Void Sale ${sale.saleNumber}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm text-ink-500">
          This restocks everything on this sale back to its original batches, reverses its revenue/COGS impact,
          and removes it from all reports. The sale itself stays visible here, marked Cancelled, with your reason
          attached — it isn't deleted. This can't be undone from this screen.
        </p>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-ink-500">Reason for voiding</span>
          <textarea
            required
            className="input min-h-[80px]"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Duplicate entry, wrong product rung up, cashier mistake…"
          />
        </label>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn btn-secondary btn-sm">Cancel</button>
          <button type="submit" disabled={saving || !reason.trim()} className="btn btn-danger btn-sm">
            {saving ? 'Voiding...' : 'Void Sale'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Info({ label, value }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wide text-ink-400">{label}</p>
      <p className="text-slate-800">{value}</p>
    </div>
  );
}

function Totals({ label, value, strong }) {
  return (
    <div className={strong ? 'font-semibold text-ink-900' : 'text-ink-500'}>
      {label}: {formatMoney(value)}
    </div>
  );
}
