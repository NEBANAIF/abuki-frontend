import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  searchTransfers, getTransfer, createTransfer,
  rejectTransfer, cancelTransfer, shipTransfer, receiveTransfer, confirmTransfer, completeTransfer, getTransferReport,
} from '../../api/transfers.js';
import { listTransferBranches } from '../../api/branches.js';
import { extractErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useBranchScope } from '../../branch/BranchContext.jsx';
import DataTable from '../../components/DataTable.jsx';
import LoadingState from '../../components/LoadingState.jsx';
import ErrorState from '../../components/ErrorState.jsx';
import Pagination from '../../components/Pagination.jsx';
import Badge from '../../components/Badge.jsx';
import Modal from '../../components/Modal.jsx';
import ProductSelect from '../../components/ProductSelect.jsx';
import { formatDateTime } from '../../utils/format.js';
import ExportButton from '../../components/ExportButton.jsx';
import { fetchAllPages } from '../../utils/exporter.js';
import FilterBar, { FilterField } from '../../components/FilterBar.jsx';
import ElegantSelect from '../../components/ElegantSelect.jsx';
import { dayStartIso, dayEndIso } from '../../utils/dateRange.js';
import SearchInput from '../../components/SearchInput.jsx';

const STATUS_TEXT = { SENDER_CONFIRMED: 'Sender confirmed', COMPLETED: 'Completed' };
const statusText = (s) => STATUS_TEXT[s];

const COLUMNS = [
  { key: 'transferNumber', header: 'Transfer #', render: (r) => <span className="font-medium text-ink-900">{r.transferNumber}</span> },
  { key: 'sourceBranchName', header: 'From' },
  { key: 'destinationBranchName', header: 'To' },
  { key: 'status', header: 'Status', render: (r) => <Badge status={r.status}>{statusText(r.status)}</Badge> },
  { key: 'requestedAt', header: 'Requested', render: (r) => formatDateTime(r.requestedAt) },
];

const EXPORT_COLUMNS = [
  { header: 'Transfer #', value: (r) => r.transferNumber },
  { header: 'Requested', value: (r) => r.requestedAt, type: 'datetime' },
  { header: 'From', value: (r) => r.sourceBranchName },
  { header: 'To', value: (r) => r.destinationBranchName },
  { header: 'Status', value: (r) => r.status },
];

/**
 * Lifecycle: Branch B (the requesting branch) asks Branch A for stock (REQUESTED). Branch A ships (SHIPPED: the shipped quantity
 * leaves its stock). Branch B counts what arrived (RECEIVED: that quantity is added to its stock and any difference is kept).
 * Branch A confirms the received quantity and difference (SENDER_CONFIRMED). An admin approves (COMPLETED - locked, and a short
 * report is shown). Only the button for the current step is offered, and only to someone who holds its permission and works
 * at the right branch (an admin works anywhere); the backend is still the real enforcer.
 */
export default function TransfersPage() {
  const { hasPermission, user } = useAuth();
  const atBranch = (branchId) => !user?.branchId || user.branchId === branchId;   // an admin (no own branch) works at any
  const { scopeParams } = useBranchScope();
  const [page, setPage] = useState(0);
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [detailStatus, setDetailStatus] = useState('idle');
  const [actionError, setActionError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  // the detail window's entry form: what is being shipped ('ship') or counted on arrival ('receive')
  const [entering, setEntering] = useState(null);
  const [qty, setQty] = useState({});
  const [entryNote, setEntryNote] = useState('');
  const [report, setReport] = useState(null);
  const resetDetailForms = () => { setEntering(null); setQty({}); setEntryNote(''); };
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [product, setProduct] = useState(null);
  const [productBoxKey, setProductBoxKey] = useState(0);

  const load = () => {
    setStatus('loading');
    searchTransfers({
      ...scopeParams, page, status: statusFilter || undefined, search: search || undefined,
      productId: product?.id, fromAt: dayStartIso(from), toAt: dayEndIso(to),
    })
      .then((res) => { setData(res); setStatus('ready'); })
      .catch((err) => { setError(extractErrorMessage(err)); setStatus('error'); });
  };

  const rangeInvalid = Boolean(from && to && from > to);
  const filtersActive = Boolean(from || to || statusFilter || search || product);
  const clearFilters = () => { setProductBoxKey((k) => k + 1); setPage(0); setFrom(''); setTo(''); setStatusFilter(''); setSearch(''); setProduct(null); };

  useEffect(() => {
    if (rangeInvalid) return undefined;
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, scopeParams.scope, scopeParams.branchId, from, to, statusFilter, search, product?.id]);

  const openTransfer = (row) => {
    setDetailStatus('loading');
    setActionError('');
    resetDetailForms();
    setReport(null);
    getTransfer(row.id)
      .then((t) => { setSelected(t); setDetailStatus('ready'); })
      .catch((err) => { setError(extractErrorMessage(err)); setDetailStatus('error'); });
  };

  // a completed transfer shows its short report
  useEffect(() => {
    if (selected?.status === 'COMPLETED') {
      getTransferReport(selected.id).then(setReport).catch(() => setReport(null));
    } else {
      setReport(null);
    }
  }, [selected?.id, selected?.status]);

  const startEntering = (kind) => {
    setQty(Object.fromEntries(selected.items.map((i) => [i.id, String(kind === 'ship' ? i.quantity : (i.shippedQuantity ?? 0))])));
    setEntering(kind);
    setActionError('');
  };
  const submitEntry = () => {
    const limit = (i) => (entering === 'ship' ? i.quantity : (i.shippedQuantity ?? 0));
    const bad = selected.items.some((i) => qty[i.id] === '' || qty[i.id] == null || Number(qty[i.id]) < 0 || Number(qty[i.id]) > limit(i));
    if (bad) { setActionError(entering === 'ship' ? 'Enter a shipped quantity for every product - from 0 up to what was requested.' : 'Enter the received quantity for every product - from 0 up to what was shipped.'); return; }
    const items = selected.items.map((i) => (entering === 'ship'
      ? { itemId: i.id, shippedQuantity: Number(qty[i.id]) }
      : { itemId: i.id, receivedQuantity: Number(qty[i.id]) }));
    const payload = { items, note: entryNote.trim() || undefined };
    runAction(() => (entering === 'ship' ? shipTransfer(selected.id, payload) : receiveTransfer(selected.id, payload)));
  };

  // a transfer notification opens its transfer here (?open=<id>)
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    const id = searchParams.get('open');
    if (id) {
      openTransfer({ id });
      setSearchParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runAction = async (fn) => {
    setActionError('');
    try {
      const updated = await fn();
      setSelected(updated);
      resetDetailForms();
      load();
    } catch (err) {
      setActionError(extractErrorMessage(err));
    }
  };

  return (
    <div>
      <h1 className="page-title mb-4">Transfers</h1>

      <div className="card card-pad">
        <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
          <ExportButton
            title="Stock Transfers" columns={EXPORT_COLUMNS} scoped productFilter
            dateField="requestedAt" dateLabel="Requested date"
            nameFields={['transferNumber', 'sourceBranchName', 'destinationBranchName']} nameLabel="Transfer # or branch"
            initialFrom={from} initialTo={to} initialProduct={product}
            fetchRows={({ serverFrom, serverTo, scopeParams: sp, productId }) => fetchAllPages(searchTransfers, {
              ...sp, productId, from: serverFrom, to: serverTo, status: statusFilter || undefined, search: search || undefined,
            })}
          />
          {hasPermission('TRANSFER_REQUEST') && (
            <button onClick={() => setCreateOpen(true)} className="btn btn-primary btn-sm">
              + New Transfer
            </button>
          )}
        </div>

        <FilterBar
          from={from} to={to} dateLabel="Requested date"
          onDates={(r) => { setPage(0); setFrom(r.from); setTo(r.to); }}
          active={filtersActive} onClear={clearFilters}
        >
          <FilterField label="Status">
            <ElegantSelect value={statusFilter} onChange={(v) => { setPage(0); setStatusFilter(v); }} ariaLabel="Filter by status" minWidth={150}>
              <option value="">All statuses</option>
              {['REQUESTED', 'SHIPPED', 'RECEIVED', 'SENDER_CONFIRMED', 'COMPLETED', 'REJECTED', 'CANCELLED'].map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
            </ElegantSelect>
          </FilterField>
          <FilterField label="Transfer #">
            <SearchInput value={search} onChange={(v) => { setPage(0); setSearch(v); }} placeholder="Search transfer number…" width="w-full sm:w-52" />
          </FilterField>
          <FilterField label="Product" className="min-w-[200px] max-w-xs flex-1">
            <ProductSelect key={productBoxKey} value={product} onChange={(p) => { setPage(0); setProduct(p); }} placeholder="All products — type to pick one…" />
          </FilterField>
        </FilterBar>

        {status === 'loading' && <LoadingState />}
        {status === 'error' && <ErrorState message={error} onRetry={load} />}
        {status === 'ready' && (
          <>
            <DataTable columns={COLUMNS} rows={data.content} onRowClick={openTransfer} emptyMessage="No transfers yet." />
            <div className="mt-3">
              <Pagination page={data.page} totalPages={data.totalPages} totalElements={data.totalElements} onPageChange={setPage} />
            </div>
          </>
        )}
      </div>

      <Modal open={!!selected || detailStatus === 'loading'} title={selected ? selected.transferNumber : 'Loading...'} onClose={() => { setSelected(null); resetDetailForms(); }} wide>
        {detailStatus === 'loading' && <LoadingState />}
        {selected && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              <Info label="From (sending)" value={selected.sourceBranchName} />
              <Info label="To (requesting)" value={selected.destinationBranchName} />
              <Info label="Status" value={<Badge status={selected.status}>{statusText(selected.status)}</Badge>} />
              <Info label="Requested By" value={selected.requestedByName} />
              <Info label="Shipped By" value={selected.shippedByName || '—'} />
              <Info label="Received By" value={selected.receivedByName || '—'} />
              <Info label="Confirmed By (sender)" value={selected.senderConfirmedByName || '—'} />
              <Info label="Approved By (admin)" value={selected.completedByName || '—'} />
            </div>

            {selected.rejectionReason && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Rejected: {selected.rejectionReason}</p>
            )}
            {selected.locked && (
              <p className="rounded-lg bg-cream-100 px-3 py-2 text-sm text-ink-600">This transfer is completed and locked - it cannot be changed or processed again.</p>
            )}

            <div className="-mx-1 overflow-x-auto px-1"><table className="w-full min-w-[460px] text-sm">
              <thead>
                <tr className="border-b border-cream-200 text-left text-xs uppercase text-ink-400">
                  <th className="py-1.5 pr-3 font-medium">Product</th>
                  <th className="py-1.5 pr-3 text-right font-medium">Requested</th>
                  {(entering === 'ship' || selected.items.some((i) => i.shippedQuantity != null)) && <th className="py-1.5 pr-3 text-right font-medium">Shipped</th>}
                  {(entering === 'receive' || selected.items.some((i) => i.receivedQuantity != null)) && <th className="py-1.5 pr-3 text-right font-medium">Received</th>}
                  {selected.items.some((i) => i.discrepancyQuantity != null) && <th className="py-1.5 pr-3 text-right font-medium">Difference</th>}
                </tr>
              </thead>
              <tbody>
                {selected.items.map((item) => (
                  <tr key={item.id || item.productId} className="border-b border-slate-50 last:border-0">
                    <td className="py-1.5 pr-3">{item.productName}</td>
                    <td className="py-1.5 pr-3 text-right">{item.quantity}</td>
                    {(entering === 'ship' || selected.items.some((i) => i.shippedQuantity != null)) && (
                      <td className="py-1.5 pr-3 text-right">
                        {entering === 'ship' ? (
                          <input type="number" min="0" max={item.quantity} aria-label={`Shipped ${item.productName}`} className="input !h-8 w-20 text-right"
                            value={qty[item.id] ?? ''} onChange={(e) => setQty((q) => ({ ...q, [item.id]: e.target.value }))} />
                        ) : (item.shippedQuantity ?? '—')}
                      </td>
                    )}
                    {(entering === 'receive' || selected.items.some((i) => i.receivedQuantity != null)) && (
                      <td className="py-1.5 pr-3 text-right">
                        {entering === 'receive' ? (
                          <input type="number" min="0" max={item.shippedQuantity ?? 0} aria-label={`Received ${item.productName}`} className="input !h-8 w-20 text-right"
                            value={qty[item.id] ?? ''} onChange={(e) => setQty((q) => ({ ...q, [item.id]: e.target.value }))} />
                        ) : (item.receivedQuantity ?? '—')}
                      </td>
                    )}
                    {selected.items.some((i) => i.discrepancyQuantity != null) && (
                      <td className={`py-1.5 pr-3 text-right ${item.discrepancyQuantity > 0 ? 'font-semibold text-amber-700' : ''}`}>
                        {item.discrepancyQuantity == null ? '—' : item.discrepancyQuantity > 0 ? `${item.discrepancyQuantity} short` : '0'}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table></div>

            {entering && (
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-ink-500">Note (optional)</span>
                <input className="input" maxLength={400} value={entryNote} onChange={(e) => setEntryNote(e.target.value)}
                  placeholder={entering === 'ship' ? 'e.g. sent with driver Abebe' : 'e.g. 2 boxes damaged'} />
              </label>
            )}
            {[['Ship note', selected.shipNote], ['Receive note', selected.receiveNote], ['Sender note', selected.confirmNote], ['Admin note', selected.completeNote]]
              .filter(([, text]) => text && !entering).map(([label, text]) => (
                <p key={label} className="text-sm text-ink-500">{label}: {text}</p>
              ))}
            {selected.status === 'REQUESTED' && !entering && (
              <p className="text-xs text-ink-400">No stock has moved. It leaves {selected.sourceBranchName} when it is shipped.</p>
            )}
            {selected.status === 'RECEIVED' && hasPermission('TRANSFER_CONFIRM') && atBranch(selected.sourceBranchId) && (
              <p className="text-xs text-ink-400">Check the received quantities and any difference above before you confirm.</p>
            )}

            {report && (
              <div className="rounded-xl border border-cream-300 p-3 text-sm">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-400">Transfer Report</p>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
                  <Info label="Requested" value={report.requestedQuantity} />
                  <Info label="Shipped" value={report.shippedQuantity} />
                  <Info label="Received" value={report.receivedQuantity} />
                  <Info label="Discrepancy" value={report.discrepancyQuantity} />
                </div>
                <p className="mt-2 text-ink-500">{report.sourceBranchName} → {report.destinationBranchName} · {statusText(report.status) || report.status}</p>
              </div>
            )}

            {actionError && <p className="alert alert-error">{actionError}</p>}

            <div className="flex flex-wrap justify-end gap-2">
              {selected.status === 'REQUESTED' && !entering && hasPermission('TRANSFER_SHIP') && atBranch(selected.sourceBranchId) && (
                <>
                  <ActionButton primary onClick={() => startEntering('ship')}>Ship Stock</ActionButton>
                  <ActionButton danger onClick={() => runAction(() => rejectTransfer(selected.id, 'Rejected by the sending branch'))}>Reject</ActionButton>
                </>
              )}
              {selected.status === 'REQUESTED' && !entering && hasPermission('TRANSFER_REQUEST') && atBranch(selected.destinationBranchId) && (
                <ActionButton danger onClick={() => runAction(() => cancelTransfer(selected.id))}>Cancel Request</ActionButton>
              )}
              {selected.status === 'SHIPPED' && !entering && hasPermission('TRANSFER_RECEIVE') && atBranch(selected.destinationBranchId) && (
                <ActionButton primary onClick={() => startEntering('receive')}>Receive &amp; Count Stock</ActionButton>
              )}
              {entering && (
                <>
                  <ActionButton onClick={resetDetailForms}>Cancel</ActionButton>
                  <ActionButton primary onClick={submitEntry}>{entering === 'ship' ? 'Confirm Shipment' : 'Confirm Received'}</ActionButton>
                </>
              )}
              {selected.status === 'RECEIVED' && hasPermission('TRANSFER_CONFIRM') && atBranch(selected.sourceBranchId) && (
                <ActionButton primary onClick={() => runAction(() => confirmTransfer(selected.id))}>Confirm Receipt</ActionButton>
              )}
              {selected.status === 'SENDER_CONFIRMED' && hasPermission('TRANSFER_ADMIN_APPROVE') && (
                <ActionButton primary onClick={() => runAction(() => completeTransfer(selected.id))}>Approve &amp; Complete</ActionButton>
              )}
            </div>
          </div>
        )}
      </Modal>

      <CreateTransferModal open={createOpen} onClose={() => setCreateOpen(false)} onCreated={() => { setCreateOpen(false); load(); }} />
    </div>
  );
}

function ActionButton({ children, onClick, primary, danger }) {
  const cls = primary ? 'btn-primary' : danger ? 'btn-danger' : 'btn-secondary';
  return <button onClick={onClick} className={`btn btn-sm ${cls}`}>{children}</button>;
}

function Info({ label, value }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wide text-ink-400">{label}</p>
      <p className="text-slate-800">{value}</p>
    </div>
  );
}

function CreateTransferModal({ open, onClose, onCreated }) {
  const { user } = useAuth();
  const [branches, setBranches] = useState([]);
  const [form, setForm] = useState(blank());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      // the request is made by the branch that needs the stock: it is the destination, the other branch supplies it
      setForm({ ...blank(), destinationBranchId: user?.branchId || '' });
      setError('');
      listTransferBranches().then(setBranches);
    }
  }, [open]);

  const addLine = () => setForm((f) => ({ ...f, items: [...f.items, { product: null, quantity: 1 }] }));
  const removeLine = (idx) => setForm((f) => ({ ...f, items: f.items.filter((_, i) => i !== idx) }));
  const updateLine = (idx, patch) => setForm((f) => ({ ...f, items: f.items.map((it, i) => (i === idx ? { ...it, ...patch } : it)) }));

  const submit = async (e) => {
    e.preventDefault();
    if (form.sourceBranchId === form.destinationBranchId) {
      setError('Source and destination branches must be different.');
      return;
    }
    if (form.items.some((i) => !i.product)) {
      setError('Pick a product from the list on every line.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await createTransfer({
        sourceBranchId: form.sourceBranchId,
        destinationBranchId: form.destinationBranchId,
        items: form.items.map((i) => ({ productId: i.product.id, quantity: Number(i.quantity) })),
      });
      onCreated();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} title="New Transfer Request" onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block"><span className="mb-1 block text-xs font-medium text-ink-500">Ask this branch for the stock (sending)</span>
            <select required className="input" value={form.sourceBranchId} onChange={(e) => setForm({ ...form, sourceBranchId: e.target.value })}>
              <option value="">Select...</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name} · {b.type === 'STORE' ? 'Store' : 'Warehouse'}</option>)}
            </select>
          </label>
          <label className="block"><span className="mb-1 block text-xs font-medium text-ink-500">Receiving branch (your branch)</span>
            <select required className="input" value={form.destinationBranchId} onChange={(e) => setForm({ ...form, destinationBranchId: e.target.value })}>
              <option value="">Select...</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name} · {b.type === 'STORE' ? 'Store' : 'Warehouse'}</option>)}
            </select>
          </label>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs font-medium text-ink-500">Items</span>
            <button type="button" onClick={addLine} className="text-xs font-medium text-sage-600 hover:underline">+ Add line</button>
          </div>
          <div className="space-y-2">
            {form.items.map((item, idx) => (
              <div key={idx} className="flex flex-wrap items-center gap-2">
                <div className="min-w-[180px] flex-1">
                  <ProductSelect
                    value={item.product}
                    onChange={(product) => updateLine(idx, { product })}
                    placeholder="Search product by name or SKU…"
                    requireAtBranches={[form.sourceBranchId, form.destinationBranchId].filter(Boolean)}
                  />
                </div>
                <input required type="number" min="1" placeholder="Qty" className="input w-24" value={item.quantity} onChange={(e) => updateLine(idx, { quantity: e.target.value })} />
                <button type="button" onClick={() => removeLine(idx)} className="text-ink-400 hover:text-red-600">✕</button>
              </div>
            ))}
          </div>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn btn-secondary btn-sm">Cancel</button>
          <button type="submit" disabled={saving || form.items.length === 0} className="btn btn-primary btn-sm">
            {saving ? 'Saving...' : 'Request Transfer'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function blank() {
  return { sourceBranchId: '', destinationBranchId: '', items: [{ product: null, quantity: 1 }] };
}
