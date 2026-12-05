import React, { useEffect, useState } from 'react';
import { searchCustomerReturns, getCustomerReturn } from '../../api/returns.js';
import { getDebt } from '../../api/debts.js';
import { searchSales, getSale } from '../../api/sales.js';
import { extractErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useBranchScope } from '../../branch/BranchContext.jsx';
import DataTable from '../../components/DataTable.jsx';
import LoadingState from '../../components/LoadingState.jsx';
import ErrorState from '../../components/ErrorState.jsx';
import Pagination from '../../components/Pagination.jsx';
import Modal from '../../components/Modal.jsx';
import Badge from '../../components/Badge.jsx';
import CustomerReturnDialog from '../sales-history/CustomerReturnDialog.jsx';
import { SettlementModal } from '../debts/DebtsPage.jsx';
import { formatMoney, formatDateTime, formatDate } from '../../utils/format.js';
import SearchInput from '../../components/SearchInput.jsx';
import ExportButton from '../../components/ExportButton.jsx';
import { fetchAllPages } from '../../utils/exporter.js';
import FilterBar, { FilterField } from '../../components/FilterBar.jsx';
import { dayStartIso, dayEndIso } from '../../utils/dateRange.js';

const SETTLE_LABELS = { MONEY_REFUND: 'Money refund', EXCHANGE_SAME: 'Same product', EXCHANGE_DIFFERENT: 'Different product' };

const COLUMNS = [
  { key: 'saleNumber', header: 'Sale #', render: (r) => <span className="font-medium text-ink-900">{r.saleNumber}</span> },
  { key: 'customerName', header: 'Customer' },
  { key: 'branchName', header: 'Branch' },
  { key: 'refundAmount', header: 'Refund', render: (r) => formatMoney(r.refundAmount), className: 'text-right' },
  { key: 'settlementType', header: 'Settled by', hideOnMobile: true, render: (r) => SETTLE_LABELS[r.settlementType] || r.settlementType },
  // OPEN while part of the refund / exchange is still owed (see My Credits & Loans), CLOSED once it is all settled.
  { key: 'settlementStatus', header: 'Settlement', render: (r) => (
    <span title={r.settlementStatus === 'OPEN' ? `${formatMoney(r.remainingAmount)} still owed${r.expectedDate ? `, expected ${r.expectedDate}` : ''}` : undefined}>
      <Badge status={r.settlementStatus} tone={r.settlementStatus === 'OPEN' ? 'warning' : 'success'} />
    </span>
  ) },
  { key: 'status', header: 'Status', hideOnMobile: true, render: (r) => <Badge status={r.status} /> },
  { key: 'createdAt', header: 'Date', render: (r) => formatDateTime(r.createdAt) },
];

const EXPORT_COLUMNS = [
  { header: 'Sale #', value: (r) => r.saleNumber },
  { header: 'Date', value: (r) => r.createdAt, type: 'datetime' },
  { header: 'Customer', value: (r) => r.customerName },
  { header: 'Branch', value: (r) => r.branchName },
  { header: 'Status', value: (r) => r.status },
  { header: 'Settled by', value: (r) => SETTLE_LABELS[r.settlementType] || r.settlementType },
  { header: 'Settlement', value: (r) => r.settlementStatus },
  { header: 'Expected date', value: (r) => r.expectedDate, type: 'date' },
  { header: 'Still owed', value: (r) => r.remainingAmount, type: 'money', total: true },
  { header: 'Refund', value: (r) => r.refundAmount, type: 'money', total: true },
];

export default function CustomerReturnsTab() {
  const { hasPermission, user } = useAuth();
  const { scopeParams } = useBranchScope();
  const [page, setPage] = useState(0);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [listSearch, setListSearch] = useState('');
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [dialogSale, setDialogSale] = useState(null);
  // The detail of one return: what came back, how it is being settled, and (while it is open) the settle button.
  const [detail, setDetail] = useState(null);
  const [detailDebt, setDetailDebt] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [settleOpen, setSettleOpen] = useState(false);

  const openReturn = async (row) => {
    setDetailLoading(true);
    setDetail(null);
    setDetailDebt(null);
    try {
      const res = await getCustomerReturn(row.id);
      setDetail(res);
      if (res.obligationId) {
        try { setDetailDebt(await getDebt(res.obligationId)); } catch { /* no access to My Credits & Loans: the summary still shows */ }
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  };
  const closeDetail = () => { setDetail(null); setDetailDebt(null); setSettleOpen(false); };

  const load = () => {
    setStatus('loading');
    searchCustomerReturns({ ...scopeParams, page, fromAt: dayStartIso(from), toAt: dayEndIso(to), search: listSearch || undefined })
      .then((res) => { setData(res); setStatus('ready'); })
      .catch((err) => { setError(extractErrorMessage(err)); setStatus('error'); });
  };
  const rangeInvalid = Boolean(from && to && from > to);
  useEffect(() => {
    if (rangeInvalid) return undefined;
    const t = setTimeout(load, listSearch ? 300 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, from, to, listSearch, scopeParams.scope, scopeParams.branchId]);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
        <ExportButton
          title="Customer Returns" columns={EXPORT_COLUMNS} scoped
          dateField="createdAt" dateLabel="Return date"
          nameFields={['saleNumber', 'customerName', 'branchName']} nameLabel="Customer or sale number"
          initialFrom={from} initialTo={to}
          fetchRows={({ serverFrom, serverTo, scopeParams: sp }) => fetchAllPages(searchCustomerReturns, { ...sp, from: serverFrom, to: serverTo, search: listSearch || undefined })}
        />
        {hasPermission('SALES_RETURN') && (
          <button onClick={() => setPickerOpen(true)} className="btn btn-primary btn-sm">
            + New Customer Return
          </button>
        )}
      </div>

      <FilterBar
        from={from} to={to} dateLabel="Return date"
        onDates={(r) => { setPage(0); setFrom(r.from); setTo(r.to); }}
        active={Boolean(from || to || listSearch)} onClear={() => { setPage(0); setFrom(''); setTo(''); setListSearch(''); }}
      >
        <FilterField label="Customer or sale #">
          <SearchInput value={listSearch} onChange={(v) => { setPage(0); setListSearch(v); }} placeholder="Search customer name, phone or sale #…" width="w-full sm:w-64" />
        </FilterField>
      </FilterBar>

      <div className="card card-pad">
        {status === 'loading' && <LoadingState />}
        {status === 'error' && <ErrorState message={error} onRetry={load} />}
        {status === 'ready' && (
          <>
            <DataTable columns={COLUMNS} rows={data.content} onRowClick={openReturn} emptyMessage="No customer returns yet." />
            <div className="mt-3">
              <Pagination page={data.page} totalPages={data.totalPages} totalElements={data.totalElements} onPageChange={setPage} />
            </div>
          </>
        )}
      </div>

      {pickerOpen && (
        <SalePickerModal
          onClose={() => setPickerOpen(false)}
          onPicked={(sale) => { setPickerOpen(false); setDialogSale(sale); }}
        />
      )}

      <Modal open={!!detail || detailLoading} title={detail ? `Return - ${detail.saleNumber}` : 'Loading...'} onClose={closeDetail}>
        {detailLoading && <LoadingState />}
        {detail && (
          <ReturnDetail
            ret={detail} debt={detailDebt} onClose={closeDetail}
            onManage={hasPermission('DEBT_MANAGE') && detailDebt && detail.settlementStatus === 'OPEN' ? () => setSettleOpen(true) : null}
          />
        )}
      </Modal>

      {settleOpen && detailDebt && detail && (
        <SettlementModal
          debt={detailDebt} user={user} onClose={() => setSettleOpen(false)}
          onDone={async (updated) => {
            setSettleOpen(false);
            setDetailDebt(updated);
            try { setDetail(await getCustomerReturn(detail.id)); } catch { /* keep the old detail */ }
            load();
          }}
        />
      )}

      {dialogSale && (
        <CustomerReturnDialog
          sale={dialogSale}
          onClose={() => setDialogSale(null)}
          onCompleted={() => { setDialogSale(null); load(); }}
        />
      )}
    </div>
  );
}

function DetailRow({ label, children }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-ink-400">{label}</span>
      <span className="text-right text-ink-700">{children}</span>
    </div>
  );
}

/**
 * Everything about one return: the sale and customer, each returned product (sold / returned now / returned in all /
 * price / refund), how the customer is being settled, what was settled when, and what is still owed. While the refund
 * or exchange is still open (and the user may manage credits) it offers Manage Settlement - the same one My Credits &
 * Loans uses.
 */
function ReturnDetail({ ret, debt, onClose, onManage }) {
  const owedNow = Number(ret.remainingAmount) || 0;
  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-1.5">
        <DetailRow label="Customer">{ret.customerName || 'Walk-in'}</DetailRow>
        <DetailRow label="Branch">{ret.branchName}</DetailRow>
        <DetailRow label="Returned on">{formatDateTime(ret.createdAt)} · {ret.processedByName}</DetailRow>
        <DetailRow label="Settled by">{SETTLE_LABELS[ret.settlementType] || ret.settlementType}</DetailRow>
        <DetailRow label="Settlement"><Badge status={ret.settlementStatus} tone={ret.settlementStatus === 'OPEN' ? 'warning' : 'success'} /></DetailRow>
        {ret.expectedDate && <DetailRow label="Expected date">{formatDate(ret.expectedDate)}</DetailRow>}
      </div>

      <div className="-mx-1 overflow-x-auto border-t border-cream-200 px-1 pt-3">
        <table className="w-full min-w-[460px] text-sm">
          <thead>
            <tr className="border-b border-cream-200 text-left text-xs uppercase text-ink-400">
              <th className="py-1.5 pr-3 font-medium">Product</th>
              <th className="py-1.5 pr-3 text-right font-medium">Sold</th>
              <th className="py-1.5 pr-3 text-right font-medium">Returned</th>
              <th className="py-1.5 pr-3 text-right font-medium">All returns</th>
              <th className="py-1.5 pr-3 text-right font-medium">Price</th>
              <th className="py-1.5 pr-3 text-right font-medium">Refund</th>
            </tr>
          </thead>
          <tbody>
            {ret.items.map((i) => (
              <tr key={i.id} className="border-b border-slate-50 last:border-0">
                <td className="py-1.5 pr-3">
                  {i.productName}
                  <span className="block text-xs text-ink-400">Batch {i.batchNumber}{i.restocked ? ' · back in stock' : ' · written off'}</span>
                </td>
                <td className="py-1.5 pr-3 text-right">{i.soldQuantity}</td>
                <td className="py-1.5 pr-3 text-right font-medium text-amber-700">{i.quantityReturned}</td>
                <td className="py-1.5 pr-3 text-right text-ink-500">{i.totalReturnedQuantity} of {i.soldQuantity}</td>
                <td className="py-1.5 pr-3 text-right">{formatMoney(i.unitPrice)}</td>
                <td className="py-1.5 pr-3 text-right">{formatMoney(i.refundAmount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="space-y-1.5 border-t border-cream-200 pt-3">
        <DetailRow label="Original sale total">{formatMoney(ret.saleTotalAmount)}</DetailRow>
        <DetailRow label="Value of this return"><strong className="text-ink-900">{formatMoney(ret.refundAmount)}</strong></DetailRow>
        {ret.obligationId && <DetailRow label="Owed to the customer">{formatMoney(ret.owedAmount)}</DetailRow>}
        {ret.obligationId && <DetailRow label="Settled so far">{formatMoney(ret.settledAmount)}</DetailRow>}
        {ret.obligationId && <DetailRow label="Still owed"><strong className={owedNow > 0 ? 'text-amber-700' : 'text-ink-900'}>{formatMoney(ret.remainingAmount)}</strong></DetailRow>}
      </div>

      <div className="border-t border-cream-200 pt-3">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-400">Settlement History</p>
        {!ret.obligationId ? (
          <p className="text-ink-500">Settled at once - no open refund. The value of the return was refunded (or taken off what the customer owed on the sale).</p>
        ) : !debt ? (
          <p className="text-ink-400">Open this refund under My Credits &amp; Loans to see each step.</p>
        ) : debt.payments.length === 0 ? (
          <p className="text-ink-400">Nothing settled yet.</p>
        ) : (
          <div className="space-y-1.5">
            {debt.payments.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-3">
                <span className="text-ink-500">
                  {formatDate(p.paymentDate)} · {p.type === 'MONEY' || !p.type ? `Refunded ${p.method}` : p.type === 'EXCHANGE_SAME' ? 'Same product given' : 'Different product given'}
                  {(p.items || []).map((i) => ` · ${i.quantity} × ${i.productName} @ ${formatMoney(i.unitValue)}`).join('')}
                  {p.cashReceived > 0 ? ` · customer paid ${formatMoney(p.cashReceived)}` : ''}
                </span>
                <span className="shrink-0 font-medium text-slate-800">{formatMoney(p.amount)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex justify-end gap-2 border-t border-cream-200 pt-3">
        <button onClick={onClose} className="btn btn-secondary btn-sm">Close</button>
        {onManage && <button onClick={onManage} className="btn btn-primary btn-sm">Manage Settlement</button>}
      </div>
    </div>
  );
}

/** Search-by-sale-number step before handing off to the existing CustomerReturnDialog, which needs the full sale (with allocations) already loaded. */
function SalePickerModal({ onClose, onPicked }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!query) { setResults([]); return; }
    const t = setTimeout(() => {
      searchSales({ search: query, size: 8 }).then((res) => setResults(res.content)).catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  const pick = async (row) => {
    setLoading(true); setError('');
    try { onPicked(await getSale(row.id)); }
    catch (err) { setError(extractErrorMessage(err)); } finally { setLoading(false); }
  };

  return (
    <Modal open title="Find the sale to return" onClose={onClose}>
      <SearchInput value={query} onChange={setQuery} placeholder="Search sale number…" autoFocus className="mb-3" width="w-full" />
      {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
      {loading && <p className="text-sm text-ink-400">Loading sale...</p>}
      <div className="max-h-64 space-y-1 overflow-y-auto">
        {results.map((r) => (
          <button key={r.id} onClick={() => pick(r)} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-cream-50">
            <span>{r.saleNumber} <span className="text-ink-400">· {r.customerName || 'Walk-in'}</span></span>
            <span className="text-ink-400">{formatDateTime(r.createdAt)}</span>
          </button>
        ))}
        {query && results.length === 0 && !loading && <p className="px-3 py-2 text-sm text-ink-400">No matching sales.</p>}
      </div>
    </Modal>
  );
}
