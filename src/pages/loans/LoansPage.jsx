import React, { useEffect, useState } from 'react';
import { searchLoans, getLoan, recordLoanPayment, settleLoanByReturn, settleLoanByExchange, getLoanExchangeQuote } from '../../api/loans.js';
import { searchProducts } from '../../api/products.js';
import { extractErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useBranchScope } from '../../branch/BranchContext.jsx';
import DataTable from '../../components/DataTable.jsx';
import LoadingState from '../../components/LoadingState.jsx';
import ErrorState from '../../components/ErrorState.jsx';
import Pagination from '../../components/Pagination.jsx';
import Badge from '../../components/Badge.jsx';
import Modal from '../../components/Modal.jsx';
import BankSelect from '../../components/BankSelect.jsx';
import { formatMoney, formatDate } from '../../utils/format.js';
import ElegantSelect from '../../components/ElegantSelect.jsx';
import ExportButton from '../../components/ExportButton.jsx';
import { fetchAllPages } from '../../utils/exporter.js';
import FilterBar, { FilterField } from '../../components/FilterBar.jsx';
import SearchInput from '../../components/SearchInput.jsx';

// OUTSTANDING (the default) hides loans that are fully paid - they are not deleted: pick "Paid" or "All loans" to see
// them, and every repayment stays listed under Payments.
const OUTSTANDING = 'OUTSTANDING';
const STATUS_FILTERS = [OUTSTANDING, '', 'OPEN', 'PARTIALLY_PAID', 'PAID', 'OVERDUE'];
// A loan that is fully settled - in money, by products, or both - is shown as Closed.
const statusLabel = (s) => (s === OUTSTANDING ? 'Still owing (default)' : s === '' ? 'All loans (incl. closed)' : s === 'PAID' ? 'CLOSED' : s.replace(/_/g, ' '));
const closedLabel = (s) => (s === 'PAID' ? 'Closed' : undefined);
const SETTLE_MODES = [
  { key: 'MONEY', label: 'Pay Money' },
  { key: 'RETURN', label: 'Return Same Product' },
  { key: 'EXCHANGE', label: 'Exchange Different Product' },
];
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const statusParams = (s) => (s === OUTSTANDING ? { outstandingOnly: true } : { status: s || undefined });
const PAYMENT_METHODS = ['CASH', 'BANK'];

const COLUMNS = [
  { key: 'customerName', header: 'Customer', render: (r) => (
    <span className="font-medium text-ink-900">{r.customerName}{r.kind === 'STORE_CREDIT' && <span className="ml-2 text-xs font-normal text-ink-400">given on credit</span>}{r.kind === 'DEBT_EXCESS' && <span className="ml-2 text-xs font-normal text-ink-400">from a settled credit</span>}</span>
  ) },
  { key: 'saleNumber', header: 'Sale #', render: (r) => r.saleNumber || '—' },
  { key: 'branchName', header: 'Branch' },
  { key: 'originalAmount', header: 'Original', render: (r) => formatMoney(r.originalAmount), className: 'text-right' },
  { key: 'remainingAmount', header: 'Owed', render: (r) => formatMoney(r.remainingAmount), className: 'text-right' },
  { key: 'dueDate', header: 'Due', render: (r) => formatDate(r.dueDate) },
  { key: 'status', header: 'Status', render: (r) => <Badge status={r.status}>{closedLabel(r.status)}</Badge> },
];

const EXPORT_COLUMNS = [
  { header: 'Customer', value: (r) => r.customerName },
  { header: 'Sale #', value: (r) => r.saleNumber || '' },
  { header: 'Branch', value: (r) => r.branchName },
  { header: 'Due date', value: (r) => r.dueDate, type: 'date' },
  { header: 'Status', value: (r) => r.status },
  { header: 'Original', value: (r) => r.originalAmount, type: 'money', total: true },
  { header: 'Paid', value: (r) => r.paidAmount, type: 'money', total: true },
  { header: 'Owed', value: (r) => r.remainingAmount, type: 'money', total: true },
];

/**
 * status filter includes OVERDUE even though it's never a persisted value
 * server-side (see LoanStatus) - the backend translates it into a
 * due-date condition itself (LoanService.search), so this just passes it
 * straight through.
 */
export default function LoansPage() {
  const { hasPermission } = useAuth();
  const { scopeParams } = useBranchScope();
  const [page, setPage] = useState(0);
  const [statusFilter, setStatusFilter] = useState(OUTSTANDING);
  const [dueFrom, setDueFrom] = useState('');
  const [dueTo, setDueTo] = useState('');
  const [search, setSearch] = useState('');
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [detailStatus, setDetailStatus] = useState('idle');
  const [payOpen, setPayOpen] = useState(false);

  const load = () => {
    setStatus('loading');
    searchLoans({ ...scopeParams, ...statusParams(statusFilter), dueFrom: dueFrom || undefined, dueTo: dueTo || undefined, search: search || undefined, page })
      .then((res) => { setData(res); setStatus('ready'); })
      .catch((err) => { setError(extractErrorMessage(err)); setStatus('error'); });
  };

  const rangeInvalid = Boolean(dueFrom && dueTo && dueFrom > dueTo);
  const filtersActive = Boolean(dueFrom || dueTo || statusFilter !== OUTSTANDING || search);
  const clearFilters = () => { setPage(0); setDueFrom(''); setDueTo(''); setStatusFilter(OUTSTANDING); setSearch(''); };

  useEffect(() => {
    if (rangeInvalid) return undefined;
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, statusFilter, dueFrom, dueTo, search, scopeParams.scope, scopeParams.branchId]);

  const openLoan = (row) => {
    setDetailStatus('loading');
    getLoan(row.id)
      .then((l) => { setSelected(l); setDetailStatus('ready'); })
      .catch((err) => { setError(extractErrorMessage(err)); setDetailStatus('error'); });
  };

  return (
    <div>
      <h1 className="page-title mb-4">Loans</h1>

      <div className="card card-pad">
        <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
          <ExportButton
            title="Loans" columns={EXPORT_COLUMNS} scoped
            dateField="dueDate" dateLabel="Due date"
            nameFields={['customerName', 'saleNumber', 'branchName']} nameLabel="Customer or sale number"
            initialFrom={dueFrom} initialTo={dueTo}
            fetchRows={({ serverFrom, serverTo, scopeParams: sp }) => fetchAllPages(searchLoans, {
              ...sp, ...statusParams(statusFilter), search: search || undefined, dueFrom: serverFrom, dueTo: serverTo,
            })}
          />
        </div>

        <FilterBar
          from={dueFrom} to={dueTo} dateLabel="Due date"
          onDates={(r) => { setPage(0); setDueFrom(r.from); setDueTo(r.to); }}
          active={filtersActive} onClear={clearFilters}
        >
          <FilterField label="Customer or sale #">
            <SearchInput value={search} onChange={(v) => { setPage(0); setSearch(v); }} placeholder="Search customer name, phone or sale #…" width="w-full sm:w-64" />
          </FilterField>
          <FilterField label="Status">
            <ElegantSelect value={statusFilter} onChange={(v) => { setPage(0); setStatusFilter(v); }} ariaLabel="Filter by loan status" minWidth={170}>
              {STATUS_FILTERS.map((s) => <option key={s || 'all'} value={s}>{statusLabel(s)}</option>)}
            </ElegantSelect>
          </FilterField>
        </FilterBar>

        {status === 'loading' && <LoadingState />}
        {status === 'error' && <ErrorState message={error} onRetry={load} />}
        {status === 'ready' && (
          <>
            <DataTable columns={COLUMNS} rows={data.content} onRowClick={openLoan} emptyMessage="No loans found." />
            <div className="mt-3">
              <Pagination page={data.page} totalPages={data.totalPages} totalElements={data.totalElements} onPageChange={setPage} />
            </div>
          </>
        )}
      </div>

      <Modal open={!!selected || detailStatus === 'loading'} title={selected ? (selected.saleNumber ? `${selected.customerName} - ${selected.saleNumber}` : selected.customerName) : 'Loading...'} onClose={() => setSelected(null)}>
        {detailStatus === 'loading' && <LoadingState />}
        {selected && (
          <div className="space-y-4 text-sm">
            <Row label="Branch" value={selected.branchName} />
            <Row label="Original Amount" value={formatMoney(selected.originalAmount)} />
            <Row label="Paid" value={formatMoney(selected.paidAmount)} />
            <Row label="Remaining" value={formatMoney(selected.remainingAmount)} strong />
            <Row label="Due Date" value={formatDate(selected.dueDate)} />
            <Row label="Status" value={<Badge status={selected.status}>{closedLabel(selected.status)}</Badge>} />
            {selected.kind === 'STORE_CREDIT' && <Row label="Given on credit to" value={selected.customerName} />}
            {selected.kind === 'DEBT_EXCESS' && <Row label="Came from" value={selected.note || 'A settled credit'} />}

            {(selected.items || []).length > 0 && (
              <div className="border-t border-cream-200 pt-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-400">Products</p>
                <div className="space-y-1.5">
                  {selected.items.map((i) => (
                    <div key={i.allocationId} className="flex items-center justify-between gap-3">
                      <span className="text-ink-500">{i.quantity} × {i.productName} @ {formatMoney(i.unitPrice)}{i.returnedQuantity > 0 ? ` · ${i.returnedQuantity} back` : ''}</span>
                      <span className="shrink-0 font-medium text-slate-800">{formatMoney(i.quantity * i.unitPrice)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="border-t border-cream-200 pt-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-400">Settlement History</p>
              {selected.payments.length === 0 && (selected.settlements || []).length === 0 ? (
                <p className="text-ink-400">No settlements recorded yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {selected.payments.map((p) => (
                    <div key={p.id} className="flex items-center justify-between">
                      <span className="text-ink-500">{formatDate(p.createdAt)} · Paid {p.method}</span>
                      <span className="font-medium text-slate-800">{formatMoney(p.amount)}</span>
                    </div>
                  ))}
                  {(selected.settlements || []).map((st) => (
                    <div key={st.id} className="flex items-center justify-between gap-3">
                      <span className="text-ink-500">
                        {formatDate(st.settlementDate)} · {st.type === 'RETURN_SAME' ? 'Returned same product' : 'Exchanged different product'}
                        {st.items.map((i) => ` · ${i.quantity} × ${i.productName} @ ${formatMoney(i.unitValue)}`).join('')}
                        {st.cashPaidOut > 0 ? ` · we paid back ${formatMoney(st.cashPaidOut)}` : ''}
                      </span>
                      <span className="shrink-0 font-medium text-slate-800">{formatMoney(st.amountCredited)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {hasPermission('SALES_CREATE') && selected.status !== 'PAID' && (
              <div className="flex justify-end border-t border-cream-200 pt-3">
                <button onClick={() => setPayOpen(true)} className="btn btn-primary btn-sm">
                  Manage Settlement
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>

      {payOpen && selected && (
        <LoanSettlementModal
          loan={selected}
          onClose={() => setPayOpen(false)}
          onDone={(updated) => { setPayOpen(false); setSelected(updated); load(); }}
        />
      )}
    </div>
  );
}

function Row({ label, value, strong }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-ink-400">{label}</span>
      <span className={strong ? 'font-semibold text-ink-900' : 'text-ink-700'}>{value}</span>
    </div>
  );
}

/**
 * Manage Settlement: settle (part of) a loan with money, by getting the original product back, or by receiving a
 * different product. Each step is recorded against this loan and lowers what is still owed; the loan stays open until
 * everything is settled, then it is closed.
 */
function LoanSettlementModal({ loan, onClose, onDone }) {
  const [mode, setMode] = useState('MONEY');
  const canReturn = (loan.items || []).some((i) => i.quantity - i.returnedQuantity > 0);
  return (
    <Modal open title="Manage Settlement" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm text-ink-500">{loan.customerName} · still owed: <strong>{formatMoney(loan.remainingAmount)}</strong></p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {SETTLE_MODES.filter((m) => loan.saleId || m.key === 'MONEY').map((m) => {   // a loan with no sale can only be paid in money
            const disabled = m.key === 'RETURN' && !canReturn;
            return (
              <button key={m.key} type="button" disabled={disabled} onClick={() => setMode(m.key)}
                title={disabled ? 'Everything that was given has already come back' : undefined}
                className={`btn btn-sm !h-auto !whitespace-normal py-2 leading-tight ${mode === m.key ? 'btn-primary' : 'btn-secondary'}`}>{m.label}</button>
            );
          })}
        </div>
        {mode === 'MONEY' && <PayMoneyForm loan={loan} onClose={onClose} onPaid={onDone} />}
        {mode === 'RETURN' && <ReturnForm loan={loan} onClose={onClose} onDone={onDone} />}
        {mode === 'EXCHANGE' && <ExchangeForm loan={loan} onClose={onClose} onDone={onDone} />}
      </div>
    </Modal>
  );
}

function Field({ label, children }) {
  return <label className="block"><span className="mb-1 block text-xs font-medium text-ink-500">{label}</span>{children}</label>;
}

/** Money moves (we pay a difference back, or the borrower pays some now): how, and through which bank. */
function MoneyChannel({ method, setMethod, bankId, setBankId, label }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Field label={label}>
        <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
          {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </Field>
      {method === 'BANK' && <div className="block"><span className="mb-1 block text-xs font-medium text-ink-500">Bank</span><BankSelect required value={bankId} onChange={setBankId} /></div>}
    </div>
  );
}

/** The borrower gives back some of the products it took (valued at what they were given for). */
function ReturnForm({ loan, onClose, onDone }) {
  const [qty, setQty] = useState({});
  const [method, setMethod] = useState('CASH');
  const [bankId, setBankId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const items = (loan.items || []).filter((i) => i.quantity - i.returnedQuantity > 0);
  const owed = Number(loan.remainingAmount);
  const value = round2(items.reduce((sum, i) => sum + (Number(qty[i.allocationId]) || 0) * i.unitPrice, 0));
  const credited = Math.min(value, owed);
  const paidBack = round2(Math.max(value - owed, 0));   // worth more than is still owed (they already paid part in money)

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const chosen = items.filter((i) => (Number(qty[i.allocationId]) || 0) > 0);
    if (chosen.length === 0) { setError('Enter how many units came back.'); return; }
    setSaving(true);
    try {
      const updated = await settleLoanByReturn(loan.id, {
        items: chosen.map((i) => ({ saleBatchAllocationId: i.allocationId, quantity: Number(qty[i.allocationId]) })),
        paymentMethod: paidBack > 0 ? method : undefined,
        bankId: paidBack > 0 && method === 'BANK' ? bankId : undefined,
      });
      onDone(updated);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="space-y-2">
        {items.map((i) => (
          <div key={i.allocationId} className="grid grid-cols-[1fr_6rem] items-end gap-2 rounded-xl border border-cream-300 p-2.5">
            <div className="text-sm">
              <p className="font-medium text-ink-900">{i.productName}</p>
              <p className="text-xs text-ink-400">Given {i.quantity} @ {formatMoney(i.unitPrice)} · {i.returnedQuantity} back · up to {i.quantity - i.returnedQuantity} now</p>
            </div>
            <Field label="Quantity">
              <input type="number" min="0" max={i.quantity - i.returnedQuantity} className="input" value={qty[i.allocationId] ?? ''}
                onChange={(e) => setQty((q) => ({ ...q, [i.allocationId]: e.target.value }))} />
            </Field>
          </div>
        ))}
      </div>
      <div className="space-y-1 rounded-xl bg-cream-100/70 px-3 py-2 text-sm text-ink-600">
        <div className="flex justify-between"><span>Value of products back</span><span className="font-semibold text-ink-900 tabular">{formatMoney(value)}</span></div>
        <div className="flex justify-between"><span>Settles this loan</span><span className="font-semibold text-ink-900 tabular">{formatMoney(credited)}</span></div>
        {paidBack > 0 && <div className="flex justify-between text-amber-700"><span>We pay them back</span><span className="font-semibold tabular">{formatMoney(paidBack)}</span></div>}
        <div className="flex justify-between"><span>Still owed after</span><span className="font-semibold text-ink-900 tabular">{formatMoney(round2(owed - credited))}</span></div>
      </div>
      {paidBack > 0 && <MoneyChannel method={method} setMethod={setMethod} bankId={bankId} setBankId={setBankId} label="Difference paid by" />}
      <p className="text-xs text-ink-400">The units go back into stock, and the sale's revenue and cost of goods are reversed for them.</p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onClose} className="btn btn-secondary btn-sm">Cancel</button>
        <button type="submit" disabled={saving || value <= 0} className="btn btn-primary btn-sm">{saving ? 'Saving...' : 'Record Return'}</button>
      </div>
    </form>
  );
}

/** The borrower gives other products instead, at an agreed value each. */
function ExchangeForm({ loan, onClose, onDone }) {
  const borrowed = new Set((loan.items || []).map((i) => i.productId));
  const blank = (k) => ({ key: k, product: null, search: '', suggestions: [], qty: '1', unitValue: '' });
  const [lines, setLines] = useState([blank('l0')]);
  const [cash, setCash] = useState('');
  const [method, setMethod] = useState('CASH');
  const [bankId, setBankId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const patch = (key, p) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));

  const search = (key, text) => {
    patch(key, { search: text, product: null, suggestions: [] });
    if (text.trim().length < 2) return;
    searchProducts({ search: text.trim(), size: 5, scope: 'SPECIFIC', branchId: loan.branchId, requireAtBranches: loan.branchId })
      .then((page) => patch(key, { suggestions: (page.content || []).filter((p) => !borrowed.has(p.id)) }))
      .catch(() => {});
  };
  const pick = (line, product) => {
    patch(line.key, { product, search: product.name, suggestions: [] });
    getLoanExchangeQuote(loan.id, product.id)
      .then((q) => patch(line.key, { unitValue: String(q.unitCost) }))
      .catch((err) => setError(extractErrorMessage(err)));
  };

  const owed = Number(loan.remainingAmount);
  const goods = round2(lines.reduce((sum, l) => sum + (Number(l.qty) || 0) * (Number(l.unitValue) || 0), 0));
  const credited = Math.min(goods, owed);
  const weOwe = round2(Math.max(goods - owed, 0));        // worth more than is owed: we pay the difference
  const afterGoods = round2(owed - credited);
  const cashNow = Math.min(Number(cash) || 0, afterGoods);
  const moneyMoves = cashNow > 0 || weOwe > 0;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const used = lines.filter((l) => (Number(l.qty) || 0) > 0);
    if (used.length === 0 || used.some((l) => !l.product || l.unitValue === '')) { setError('Pick each product and enter its value.'); return; }
    setSaving(true);
    try {
      const updated = await settleLoanByExchange(loan.id, {
        lines: used.map((l) => ({ productId: l.product.id, quantity: Number(l.qty), unitValue: Number(l.unitValue) })),
        cashReceived: cashNow > 0 ? cashNow : undefined,
        method: moneyMoves ? method : undefined,
        bankId: moneyMoves && method === 'BANK' ? bankId : undefined,
      });
      onDone(updated);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="space-y-2">
        {lines.map((l) => (
          <div key={l.key} className="space-y-2 rounded-xl border border-cream-300 p-2.5">
            <div>
              <Field label="Product received">
                <input className="input" value={l.search} placeholder="Search products…" autoComplete="off" onChange={(e) => search(l.key, e.target.value)} />
              </Field>
              {l.suggestions.length > 0 && (
                <ul className="mt-1 divide-y divide-cream-200 overflow-hidden rounded-xl border border-cream-300 bg-cream-50 shadow-xs">
                  {l.suggestions.map((p) => (
                    <li key={p.id}>
                      <button type="button" onClick={() => pick(l, p)} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-cream-100">
                        <span>{p.name} <span className="text-ink-400">({p.sku})</span></span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Quantity"><input type="number" min="1" className="input" value={l.qty} onChange={(e) => patch(l.key, { qty: e.target.value })} /></Field>
              <Field label="Value each"><input type="number" min="0" step="0.01" className="input" value={l.unitValue} onChange={(e) => patch(l.key, { unitValue: e.target.value })} /></Field>
            </div>
          </div>
        ))}
        <button type="button" onClick={() => setLines((ls) => [...ls, blank(`l${ls.length}-${Date.now()}`)])} className="text-xs font-semibold text-sage-700">+ Add another product</button>
      </div>
      <div className="space-y-1 rounded-xl bg-cream-100/70 px-3 py-2 text-sm text-ink-600">
        <div className="flex justify-between"><span>Value of products received</span><span className="font-semibold text-ink-900 tabular">{formatMoney(goods)}</span></div>
        <div className="flex justify-between"><span>Settles this loan</span><span className="font-semibold text-ink-900 tabular">{formatMoney(credited)}</span></div>
        {weOwe > 0 && <div className="flex justify-between text-amber-700"><span>We pay them the difference</span><span className="font-semibold tabular">{formatMoney(weOwe)}</span></div>}
        {afterGoods > 0 && <div className="flex justify-between"><span>Still owed after the products</span><span className="font-semibold text-amber-700 tabular">{formatMoney(afterGoods)}</span></div>}
      </div>
      {afterGoods > 0 && (
        <Field label="Also receive money now (optional)">
          <input type="number" min="0" max={afterGoods} step="0.01" className="input" value={cash} placeholder={`up to ${formatMoney(afterGoods)}`} onChange={(e) => setCash(e.target.value)} />
        </Field>
      )}
      {moneyMoves && <MoneyChannel method={method} setMethod={setMethod} bankId={bankId} setBankId={setBankId} label={weOwe > 0 && cashNow === 0 ? 'Difference paid by' : 'Paid by'} />}
      <p className="text-xs text-ink-400">The products go into stock at the value agreed here. Money paid or received is registered on the Payments page.</p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onClose} className="btn btn-secondary btn-sm">Cancel</button>
        <button type="submit" disabled={saving || goods + cashNow <= 0} className="btn btn-primary btn-sm">{saving ? 'Saving...' : 'Record Exchange'}</button>
      </div>
    </form>
  );
}

function PayMoneyForm({ loan, onClose, onPaid }) {
  const [method, setMethod] = useState('CASH');
  const [amount, setAmount] = useState(loan.remainingAmount);
  const [bankId, setBankId] = useState('');
  const [accountReference, setAccountReference] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const updated = await recordLoanPayment(loan.id, {
        method, amount: Number(amount),
        bankId: method === 'BANK' ? bankId : undefined,
        accountReference: accountReference || undefined,
      });
      onPaid(updated);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
        <p className="text-sm text-ink-500">Remaining balance: <strong>{formatMoney(loan.remainingAmount)}</strong></p>
        <label className="block"><span className="mb-1 block text-xs font-medium text-ink-500">Amount</span>
          <input required type="number" min="0.01" max={loan.remainingAmount} step="0.01" className="input" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className="block"><span className="mb-1 block text-xs font-medium text-ink-500">Method</span>
          <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
            {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        {method === 'BANK' && (
          <div className="block"><span className="mb-1 block text-xs font-medium text-ink-500">Bank</span>
            <BankSelect required value={bankId} onChange={setBankId} />
          </div>
        )}
        <label className="block"><span className="mb-1 block text-xs font-medium text-ink-500">Reference (optional)</span>
          <input className="input" value={accountReference} onChange={(e) => setAccountReference(e.target.value)} />
        </label>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn btn-secondary btn-sm">Cancel</button>
          <button type="submit" disabled={saving} className="btn btn-primary btn-sm">
            {saving ? 'Saving...' : 'Record Payment'}
          </button>
        </div>
    </form>
  );
}
