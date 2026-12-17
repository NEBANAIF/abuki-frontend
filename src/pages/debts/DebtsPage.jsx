import React, { useEffect, useState } from 'react';
import { searchDebts, getDebt, getDebtSummary, createDebt, updateDebt, recordDebtPayment, settleDebtByExchange, getExchangeQuote } from '../../api/debts.js';
import { searchProducts } from '../../api/products.js';
import { listBranches } from '../../api/branches.js';
import { extractErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import DataTable from '../../components/DataTable.jsx';
import LoadingState from '../../components/LoadingState.jsx';
import ErrorState from '../../components/ErrorState.jsx';
import Pagination from '../../components/Pagination.jsx';
import Badge from '../../components/Badge.jsx';
import Modal from '../../components/Modal.jsx';
import KpiCard from '../../components/KpiCard.jsx';
import Icon from '../../components/Icon.jsx';
import ElegantSelect from '../../components/ElegantSelect.jsx';
import BankSelect from '../../components/BankSelect.jsx';
import SearchInput from '../../components/SearchInput.jsx';
import { formatMoney, formatDate } from '../../utils/format.js';
import { useBranchScope } from '../../branch/BranchContext.jsx';

// "Still owing" (the default) hides fully paid debts; nothing is deleted - pick "All" or "Paid" to see them.
const OUTSTANDING = 'OUTSTANDING';
const STATUS_FILTERS = [OUTSTANDING, '', 'OPEN', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED'];
// A credit that is fully settled - in money, by products, or both - is shown as Closed.
const statusLabel = (s) => (s === OUTSTANDING ? 'Still owing (default)' : s === '' ? 'All (incl. closed / cancelled)' : s === 'PAID' ? 'CLOSED' : s.replace(/_/g, ' '));
const closedLabel = (s) => (s === 'PAID' ? 'Closed' : undefined);
const statusParams = (s) => {
  if (s === OUTSTANDING) return { outstandingOnly: true };
  if (s === 'OVERDUE') return { overdueOnly: true };
  return { status: s || undefined };
};

const TYPES = ['BANK_LOAN', 'SUPPLIER_CREDIT', 'PERSONAL', 'OTHER'];
// CUSTOMER_REFUND is created by a customer return (money or products owed to the customer), never entered by hand.
const FILTER_TYPES = [...TYPES, 'CUSTOMER_REFUND'];
const typeLabel = (t) => ({ BANK_LOAN: 'Bank loan', SUPPLIER_CREDIT: 'Supplier credit', PERSONAL: 'Borrowed from a person', OTHER: 'Other', CUSTOMER_REFUND: 'Customer refund' }[t] || t);
const PAYMENT_METHODS = ['CASH', 'BANK'];
const SETTLE_MODES = [
  { key: 'MONEY', label: 'Pay Money' },
  { key: 'EXCHANGE_SAME', label: 'Exchange Same Product' },
  { key: 'EXCHANGE_DIFFERENT', label: 'Exchange Different Product' },
];
const today = () => new Date().toISOString().slice(0, 10);

// A supplier credit or a customer refund belongs to the branch it came from and is always settled there. A bank loan or any
// other credit entered by hand defaults to its own branch but may be paid from another.
const isBranchBound = (debt) => !!debt.branchId && ['SUPPLIER_CREDIT', 'CUSTOMER_REFUND'].includes(debt.debtType);

function BranchField({ debt, user, branches, branchId, setBranchId, label }) {
  if (isBranchBound(debt)) {
    return <p className="text-sm text-ink-500">{label}: <strong className="text-ink-900">{debt.branchName}</strong> <span className="text-xs text-ink-400">(the branch this credit belongs to)</span></p>;
  }
  if (user?.branchId) {
    return <p className="text-sm text-ink-500">{label}: <strong className="text-ink-900">{debt.branchName || user.branchName || 'your branch'}</strong></p>;
  }
  return (
    <Field label={`${label}${debt.branchName ? ` (default: ${debt.branchName})` : ''}`}>
      <select required className="input" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
        <option value="">Choose a branch</option>
        {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
    </Field>
  );
}

const COLUMNS = [
  { key: 'lenderName', header: 'Lender', render: (r) => <span className="font-medium text-ink-900">{r.lenderName}</span> },
  { key: 'debtType', header: 'Type', render: (r) => typeLabel(r.debtType) },
  { key: 'branchName', header: 'Branch', hideOnMobile: true, render: (r) => r.branchName || '—' },
  { key: 'totalAmount', header: 'To repay', render: (r) => formatMoney(r.totalAmount), className: 'text-right' },
  { key: 'remainingAmount', header: 'Still owed', render: (r) => formatMoney(r.remainingAmount), className: 'text-right' },
  { key: 'dueDate', header: 'Due', render: (r) => (r.dueDate ? formatDate(r.dueDate) : '—') },
  { key: 'status', header: 'Status', render: (r) => <Badge status={r.overdue ? 'OVERDUE' : r.status}>{r.overdue ? undefined : closedLabel(r.status)}</Badge> },
];

/** The business's OWN credits and loans - money it owes to banks, suppliers and people. Customer loans live on the Loans page. */
export default function DebtsPage() {
  const { hasPermission, user } = useAuth();
  const { scopeParams } = useBranchScope();   // a branch user only ever gets their own branch's credits; the admin's branch picker narrows theirs
  const canManage = hasPermission('DEBT_MANAGE');

  const [page, setPage] = useState(0);
  const [statusFilter, setStatusFilter] = useState(OUTSTANDING);
  const [typeFilter, setTypeFilter] = useState('');
  const [search, setSearch] = useState('');
  const [data, setData] = useState(null);
  const [summary, setSummary] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [formFor, setFormFor] = useState(undefined); // undefined = closed, null = new, object = edit
  const [payOpen, setPayOpen] = useState(false);
  const [notice, setNotice] = useState('');

  const load = () => {
    setStatus('loading');
    Promise.all([
      searchDebts({ ...scopeParams, ...statusParams(statusFilter), type: typeFilter || undefined, search: search || undefined, page }),
      getDebtSummary(scopeParams),
    ])
      .then(([list, sum]) => { setData(list); setSummary(sum); setStatus('ready'); })
      .catch((err) => { setError(extractErrorMessage(err)); setStatus('error'); });
  };

  useEffect(() => {
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, statusFilter, typeFilter, search, scopeParams.scope, scopeParams.branchId]);

  const openDebt = (row) => {
    getDebt(row.id).then(setSelected).catch((err) => setError(extractErrorMessage(err)));
  };

  const filtersActive = statusFilter !== OUTSTANDING || typeFilter || search;
  const clearFilters = () => { setPage(0); setStatusFilter(OUTSTANDING); setTypeFilter(''); setSearch(''); };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title">My Credits &amp; Loans</h1>
        {canManage && (
          <button onClick={() => setFormFor(null)} className="btn btn-primary btn-sm">+ New Credit / Loan</button>
        )}
      </div>
      <p className="-mt-2 mb-4 text-sm text-ink-500">Money your business owes to banks, suppliers and other people. Customer credit is on the Loans page.</p>

      {notice && <p className="alert alert-success mb-3">{notice}</p>}

      {summary && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard index={0} label="Still owed" value={formatMoney(summary.totalRemaining)} warn={summary.totalRemaining > 0} hint={`${summary.openCount} open`} />
          <KpiCard index={1} label="Overdue" value={formatMoney(summary.overdueRemaining)} warn={summary.overdueCount > 0} hint={`${summary.overdueCount} overdue`} />
          <KpiCard index={2} label="Total borrowed" value={formatMoney(summary.totalBorrowed)} />
          <KpiCard index={3} label="Total repaid" value={formatMoney(summary.totalPaid)} emphasize />
        </div>
      )}

      <div className="card card-pad">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <label className="block"><span className="mb-1 block text-xs font-medium text-ink-500">Lender</span>
            <SearchInput value={search} onChange={(v) => { setPage(0); setSearch(v); }} placeholder="Search lender or note…" width="w-full sm:w-64" />
          </label>
          <label className="block"><span className="mb-1 block text-xs font-medium text-ink-500">Status</span>
            <ElegantSelect value={statusFilter} onChange={(v) => { setPage(0); setStatusFilter(v); }} ariaLabel="Filter by status" minWidth={170}>
              {STATUS_FILTERS.map((s) => <option key={s || 'all'} value={s}>{statusLabel(s)}</option>)}
            </ElegantSelect>
          </label>
          <label className="block"><span className="mb-1 block text-xs font-medium text-ink-500">Type</span>
            <ElegantSelect value={typeFilter} onChange={(v) => { setPage(0); setTypeFilter(v); }} ariaLabel="Filter by type" minWidth={170}>
              <option value="">All types</option>
              {FILTER_TYPES.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}
            </ElegantSelect>
          </label>
          {filtersActive && <button onClick={clearFilters} className="btn btn-secondary btn-sm">Clear filters</button>}
        </div>

        {status === 'loading' && !data && <LoadingState />}
        {status === 'error' && <ErrorState message={error} onRetry={load} />}
        {data && status !== 'error' && (
          <>
            <DataTable columns={COLUMNS} rows={data.content} onRowClick={openDebt} emptyMessage="No credits or loans found." />
            <div className="mt-3">
              <Pagination page={data.page} totalPages={data.totalPages} totalElements={data.totalElements} onPageChange={setPage} />
            </div>
          </>
        )}
      </div>

      <Modal open={!!selected} title={selected ? selected.lenderName : ''} onClose={() => setSelected(null)}>
        {selected && (
          <div className="space-y-4 text-sm">
            <Row label="Type" value={typeLabel(selected.debtType)} />
            <Row label="Branch" value={selected.branchName || '—'} />
            {selected.purchaseOrderNumber && <Row label="Purchase order" value={selected.purchaseOrderNumber} />}
            {selected.description && <Row label="Description" value={selected.description} />}
            <Row label={selected.debtType === 'CUSTOMER_REFUND' ? 'Refund owed' : 'Amount borrowed'} value={formatMoney(selected.principalAmount)} />
            {selected.interestAmount > 0 && <Row label="Interest / fees" value={formatMoney(selected.interestAmount)} />}
            <Row label="Total to repay" value={formatMoney(selected.totalAmount)} />
            <Row label="Repaid so far" value={formatMoney(selected.paidAmount)} />
            <Row label="Still owed" value={formatMoney(selected.remainingAmount)} strong />
            <Row label="Started" value={formatDate(selected.startDate)} />
            <Row label="Due date" value={selected.dueDate ? formatDate(selected.dueDate) : '—'} />
            <Row label="Status" value={<Badge status={selected.overdue ? 'OVERDUE' : selected.status}>{selected.overdue ? undefined : closedLabel(selected.status)}</Badge>} />
            {selected.notes && <Row label="Notes" value={selected.notes} />}

            <div className="border-t border-cream-200 pt-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-400">Settlement History</p>
              {selected.payments.length === 0 ? (
                <p className="text-ink-400">No settlements recorded yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {selected.payments.map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-3">
                      <span className="text-ink-500">
                        {formatDate(p.paymentDate)} · {p.type === 'MONEY' || !p.type ? p.method : p.type === 'EXCHANGE_SAME' ? 'Exchanged same product' : 'Exchanged different product'}
                        {(p.items || []).map((i) => ` · ${i.quantity} × ${i.productName} @ ${formatMoney(i.unitValue)}`).join('')}
                        {p.cashReceived > 0 ? ` · supplier paid back ${formatMoney(p.cashReceived)}` : ''}
                        {p.type !== 'MONEY' && p.method ? ` · ${formatMoney(p.amount - p.goodsValue + p.cashReceived)} ${p.method}` : ''}
                        {p.reference ? ` · ${p.reference}` : ''}{p.note ? ` · ${p.note}` : ''}
                      </span>
                      <span className="shrink-0 font-medium text-slate-800">{formatMoney(p.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {canManage && selected.status !== 'CANCELLED' && (
              <div className="flex justify-end gap-2 border-t border-cream-200 pt-3">
                {selected.debtType !== 'CUSTOMER_REFUND' && (
                  <button onClick={() => setFormFor(selected)} className="btn btn-secondary btn-sm inline-flex items-center gap-1.5">
                    <Icon name="edit" size={14} /> Edit
                  </button>
                )}
                {selected.status !== 'PAID' && (
                  <button onClick={() => setPayOpen(true)} className="btn btn-primary btn-sm">Manage Settlement</button>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      {formFor !== undefined && (
        <DebtFormModal
          debt={formFor}
          onClose={() => setFormFor(undefined)}
          onSaved={(saved, wasNew) => {
            setFormFor(undefined);
            setSelected(wasNew ? null : saved);
            setNotice(wasNew ? 'Credit / loan added.' : 'Changes saved.');
            load();
          }}
        />
      )}

      {payOpen && selected && (
        <SettlementModal
          debt={selected}
          user={user}
          onClose={() => setPayOpen(false)}
          onDone={(updated) => { setPayOpen(false); setSelected(updated); setNotice('Settlement recorded.'); load(); }}
        />
      )}
    </div>
  );
}

function Row({ label, value, strong }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-ink-400">{label}</span>
      <span className={`text-right ${strong ? 'font-semibold text-ink-900' : 'text-ink-700'}`}>{value}</span>
    </div>
  );
}

function Field({ label, children }) {
  return <label className="block"><span className="mb-1 block text-xs font-medium text-ink-500">{label}</span>{children}</label>;
}

/** Add a new credit/loan, or edit an existing one (debt = null for new). */
function DebtFormModal({ debt, onClose, onSaved }) {
  const { user } = useAuth();
  const editing = !!debt;
  // The branch this credit belongs to (paying it defaults to it). A credit from a purchase keeps the purchase's branch.
  const [formBranchId, setFormBranchId] = useState(debt?.branchId ?? user?.branchId ?? '');
  const [formBranches, setFormBranches] = useState([]);
  useEffect(() => {
    if (!user?.branchId) listBranches().then(setFormBranches).catch(() => setFormBranches([]));
  }, [user?.branchId]);
  const [form, setForm] = useState({
    lenderName: debt?.lenderName ?? '',
    debtType: debt?.debtType ?? 'BANK_LOAN',
    description: debt?.description ?? '',
    principalAmount: debt?.principalAmount ?? '',
    interestAmount: debt?.interestAmount ?? '',
    startDate: debt?.startDate ?? today(),
    dueDate: debt?.dueDate ?? '',
    notes: debt?.notes ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const total = (Number(form.principalAmount) || 0) + (Number(form.interestAmount) || 0);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const payload = {
      lenderName: form.lenderName.trim(),
      debtType: form.debtType,
      description: form.description.trim() || undefined,
      principalAmount: Number(form.principalAmount),
      interestAmount: form.interestAmount === '' ? 0 : Number(form.interestAmount),
      startDate: form.startDate,
      dueDate: form.dueDate || undefined,
      notes: form.notes.trim() || undefined,
      branchId: formBranchId || undefined,
    };
    try {
      const saved = editing ? await updateDebt(debt.id, payload) : await createDebt(payload);
      onSaved(saved, !editing);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open title={editing ? 'Edit Credit / Loan' : 'New Credit / Loan'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Lender (who you owe)">
            <input required maxLength={200} className="input" placeholder="e.g. Awash Bank, Wang Trading" value={form.lenderName} onChange={(e) => set({ lenderName: e.target.value })} />
          </Field>
          <Field label="Type">
            <select className="input" value={form.debtType} onChange={(e) => set({ debtType: e.target.value })}>
              {TYPES.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Description (optional)">
          <input maxLength={500} className="input" placeholder="e.g. working-capital loan" value={form.description} onChange={(e) => set({ description: e.target.value })} />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Amount borrowed">
            <input required type="number" min="0.01" step="0.01" className="input" value={form.principalAmount} onChange={(e) => set({ principalAmount: e.target.value })} />
          </Field>
          <Field label="Interest / fees to add (optional)">
            <input type="number" min="0" step="0.01" className="input" value={form.interestAmount} onChange={(e) => set({ interestAmount: e.target.value })} />
          </Field>
        </div>
        <p className="text-sm text-ink-500">Total to repay: <strong>{formatMoney(total)}</strong></p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Start date">
            <input required type="date" className="input" value={form.startDate} onChange={(e) => set({ startDate: e.target.value })} />
          </Field>
          <Field label="Due date (optional)">
            <input type="date" className="input" value={form.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
          </Field>
        </div>
        {!user?.branchId && !debt?.purchaseOrderNumber && (
          <Field label="Branch (the credit belongs to - paying it defaults to this branch)">
            <select className="input" value={formBranchId} onChange={(e) => setFormBranchId(e.target.value)}>
              <option value="">Whole business (no branch - only the Super Admin sees it)</option>
              {formBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Notes (optional)">
          <textarea rows={2} maxLength={1000} className="input" value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn btn-secondary btn-sm">Cancel</button>
          <button type="submit" disabled={saving} className="btn btn-primary btn-sm">{saving ? 'Saving...' : editing ? 'Save changes' : 'Add'}</button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Manage Settlement: settle (part of) a credit with money, by giving the supplier the same product, or by giving a
 * different product. Every option is recorded against this credit and lowers what is still owed.
 */
export function SettlementModal({ debt, user, onClose, onDone }) {
  const [mode, setMode] = useState('MONEY');
  const sameAvailable = (debt.items || []).some((i) => i.quantity - i.exchangedQuantity > 0);
  return (
    <Modal open title="Manage Settlement" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm text-ink-500">{debt.lenderName} · still owed: <strong>{formatMoney(debt.remainingAmount)}</strong></p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {SETTLE_MODES.map((m) => {
            const disabled = m.key === 'EXCHANGE_SAME' && !sameAvailable;
            return (
              <button key={m.key} type="button" disabled={disabled} onClick={() => setMode(m.key)}
                title={disabled ? 'This credit has no product left to give back' : undefined}
                className={`btn btn-sm !h-auto !whitespace-normal py-2 leading-tight ${mode === m.key ? 'btn-primary' : 'btn-secondary'}`}>{m.label}</button>
            );
          })}
        </div>
        {mode === 'MONEY'
          ? <MoneyForm debt={debt} user={user} onClose={onClose} onDone={onDone} />
          : <ExchangeForm key={mode} debt={debt} type={mode} user={user} onClose={onClose} onDone={onDone} />}
      </div>
    </Modal>
  );
}

function MoneyForm({ debt, user, onClose, onDone }) {
  const [form, setForm] = useState({ amount: debt.remainingAmount, paymentDate: today(), method: 'CASH', reference: '', note: '' });
  const [bankId, setBankId] = useState('');
  // Money paid is registered on the Payments page at a branch: by default the credit's own branch (see BranchField).
  const [branchId, setBranchId] = useState(debt.branchId || user?.branchId || '');
  const [branches, setBranches] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  useEffect(() => {
    if (!user?.branchId && !isBranchBound(debt)) listBranches().then(setBranches).catch(() => setBranches([]));
  }, [user?.branchId, debt]);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const updated = await recordDebtPayment(debt.id, {
        amount: Number(form.amount),
        paymentDate: form.paymentDate,
        method: form.method,
        branchId: branchId || undefined,
        bankId: form.method === 'BANK' ? bankId : undefined,
        reference: form.reference.trim() || undefined,
        note: form.note.trim() || undefined,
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
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Amount paid (full or partial)">
          <input required type="number" min="0.01" max={debt.remainingAmount} step="0.01" className="input" value={form.amount} onChange={(e) => set({ amount: e.target.value })} />
        </Field>
        <Field label="Date paid">
          <input required type="date" max={today()} className="input" value={form.paymentDate} onChange={(e) => set({ paymentDate: e.target.value })} />
        </Field>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Paid by">
          <select className="input" value={form.method} onChange={(e) => set({ method: e.target.value })}>
            {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m.charAt(0) + m.slice(1).toLowerCase()}</option>)}
          </select>
        </Field>
        <Field label="Reference (optional)">
          <input maxLength={255} className="input" placeholder="receipt / transfer no." value={form.reference} onChange={(e) => set({ reference: e.target.value })} />
        </Field>
      </div>
      {form.method === 'BANK' && <Field label="Bank"><BankSelect required value={bankId} onChange={setBankId} /></Field>}
      <BranchField debt={debt} user={user} branches={branches} branchId={branchId} setBranchId={setBranchId} label="Paid from branch" />
      <Field label="Note (optional)">
        <input maxLength={400} className="input" value={form.note} onChange={(e) => set({ note: e.target.value })} />
      </Field>
      <p className="text-sm text-ink-500">Still owed after this: <strong>{formatMoney(Math.max(debt.remainingAmount - (Number(form.amount) || 0), 0))}</strong></p>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onClose} className="btn btn-secondary btn-sm">Cancel</button>
        <button type="submit" disabled={saving} className="btn btn-primary btn-sm">{saving ? 'Saving...' : 'Record Payment'}</button>
      </div>
    </form>
  );
}

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Give the supplier products instead of money. Same product: pick how many of the credit's own items to give back
 * (valued at what they were bought for). Different product: pick another product from stock and an agreed unit value
 * (starts at what it cost). The goods' value is credited to the credit; any difference is shown as still to pay or to receive.
 */
function ExchangeForm({ debt, type, user, onClose, onDone }) {
  const same = type === 'EXCHANGE_SAME';
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState(debt.branchId || user?.branchId || '');
  const [date, setDate] = useState(today());
  // Goods worth more than is owed: did the other side pay the difference back in money now? If not, it becomes a loan they owe.
  const [paidBack, setPaidBack] = useState(false);
  const [lines, setLines] = useState(() => (same
    ? (debt.items || []).filter((i) => i.quantity - i.exchangedQuantity > 0).map((i) => ({ key: i.id, item: i, qty: '' }))
    : [{ key: 'l0', product: null, search: '', suggestions: [], qty: '1', unitValue: '', available: null }]));
  const [cash, setCash] = useState('');
  const [method, setMethod] = useState('CASH');
  const [bankId, setBankId] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user?.branchId && !isBranchBound(debt)) listBranches().then(setBranches).catch(() => setBranches([]));
  }, [user?.branchId, debt]);

  const patch = (key, p) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));

  // Different product: search this branch's stock as the user types.
  const search = (key, text) => {
    patch(key, { search: text, product: null, suggestions: [] });
    if (text.trim().length < 2 || !branchId) return;
    searchProducts({ search: text.trim(), size: 5, scope: 'SPECIFIC', branchId, requireAtBranches: branchId })
      .then((page) => patch(key, { suggestions: (page.content || []).filter((p) => !(debt.items || []).some((i) => i.productId === p.id)) }))
      .catch(() => {});
  };
  const pick = (line, product) => {
    patch(line.key, { product, search: product.name, suggestions: [], available: product.availableStock ?? null });
    getExchangeQuote(debt.id, { productId: product.id, branchId, quantity: Number(line.qty) || 1 })
      .then((q) => patch(line.key, { unitValue: String(q.unitCost), available: q.available }))
      .catch((err) => setError(extractErrorMessage(err)));
  };

  const valueOf = (l) => {
    const qty = Number(l.qty) || 0;
    return round2(qty * (same ? l.item.unitCost : Number(l.unitValue) || 0));
  };
  const goods = round2(lines.reduce((sum, l) => sum + valueOf(l), 0));
  const owed = Number(debt.remainingAmount);
  const applied = Math.min(goods, owed);
  const receive = round2(Math.max(goods - owed, 0));         // worth more than is owed: the difference
  const receiveCash = paidBack ? receive : 0;                // ...of which money actually came in now
  const afterGoods = round2(owed - applied);                 // still owed once the goods are credited
  const cashNow = Math.min(Number(cash) || 0, afterGoods);
  const stillOwed = round2(afterGoods - cashNow);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const used = lines.filter((l) => (Number(l.qty) || 0) > 0);
    if (!branchId) { setError('Choose the branch the products come from.'); return; }
    if (used.length === 0) { setError('Enter the quantity to give.'); return; }
    if (!same && used.some((l) => !l.product || !(Number(l.unitValue) >= 0) || l.unitValue === '')) { setError('Pick the product and enter its value.'); return; }
    if (!same && used.some((l) => l.available != null && Number(l.qty) > l.available)) { setError('You do not have that many in stock.'); return; }
    if (same && goods > owed) { setError(`These goods are worth ${formatMoney(goods)} but only ${formatMoney(owed)} is still owed.`); return; }
    setSaving(true);
    try {
      const updated = await settleDebtByExchange(debt.id, {
        type,
        branchId,
        paymentDate: date,
        lines: used.map((l) => (same
          ? { debtItemId: l.item.id, productId: l.item.productId, quantity: Number(l.qty) }
          : { productId: l.product.id, quantity: Number(l.qty), unitValue: Number(l.unitValue) })),
        cashPaid: cashNow > 0 ? cashNow : undefined,
        // money moves in this step when cash is paid, or when the supplier pays the difference back
        method: cashNow > 0 || receiveCash > 0 ? method : undefined,
        bankId: (cashNow > 0 || receiveCash > 0) && method === 'BANK' ? bankId : undefined,
        excessPaidInCash: receive > 0 ? paidBack : undefined,
        note: note.trim() || undefined,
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
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><BranchField debt={debt} user={user} branches={branches} branchId={branchId} setBranchId={setBranchId} label="Products come from" /></div>
        <Field label="Date">
          <input required type="date" max={today()} className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>

      <div className="space-y-2">
        {lines.map((l) => (same ? (
          <div key={l.key} className="grid grid-cols-[1fr_6rem] items-end gap-2 rounded-xl border border-cream-300 p-2.5">
            <div className="text-sm">
              <p className="font-medium text-ink-900">{l.item.productName}</p>
              <p className="text-xs text-ink-400">Bought {l.item.quantity} @ {formatMoney(l.item.unitCost)} · {l.item.exchangedQuantity} given back · up to {l.item.quantity - l.item.exchangedQuantity} now</p>
            </div>
            <Field label="Quantity">
              <input type="number" min="0" max={l.item.quantity - l.item.exchangedQuantity} className="input" value={l.qty} onChange={(e) => patch(l.key, { qty: e.target.value })} />
            </Field>
          </div>
        ) : (
          <div key={l.key} className="space-y-2 rounded-xl border border-cream-300 p-2.5">
            <div className="relative">
              <Field label="Product to give">
                <input className="input" value={l.search} placeholder="Search your products…" autoComplete="off" onChange={(e) => search(l.key, e.target.value)} />
              </Field>
              {l.suggestions.length > 0 && (
                <ul className="mt-1 divide-y divide-cream-200 overflow-hidden rounded-xl border border-cream-300 bg-cream-50 shadow-xs">
                  {l.suggestions.map((p) => (
                    <li key={p.id}>
                      <button type="button" onClick={() => pick(l, p)} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-cream-100">
                        <span>{p.name} <span className="text-ink-400">({p.sku})</span></span>
                        <span className="text-xs text-ink-400">{p.availableStock ?? 0} in stock</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label={l.available != null ? `Quantity (${l.available} in stock)` : 'Quantity'}>
                <input type="number" min="1" max={l.available ?? undefined} className="input" value={l.qty} onChange={(e) => patch(l.key, { qty: e.target.value })} />
              </Field>
              <Field label="Value each">
                <input type="number" min="0" step="0.01" className="input" value={l.unitValue} onChange={(e) => patch(l.key, { unitValue: e.target.value })} />
              </Field>
            </div>
          </div>
        )))}
        {!same && (
          <button type="button" onClick={() => setLines((ls) => [...ls, { key: `l${ls.length}-${Date.now()}`, product: null, search: '', suggestions: [], qty: '1', unitValue: '', available: null }])}
            className="text-xs font-semibold text-sage-700">+ Add another product</button>
        )}
      </div>

      <div className="space-y-1 rounded-xl bg-cream-100/70 px-3 py-2 text-sm text-ink-600">
        <div className="flex justify-between"><span>Value of products given</span><span className="font-semibold text-ink-900 tabular">{formatMoney(goods)}</span></div>
        <div className="flex justify-between"><span>Credited to this credit</span><span className="font-semibold text-ink-900 tabular">{formatMoney(applied)}</span></div>
        {receive > 0 && paidBack && <div className="flex justify-between text-sage-700"><span>{debt.debtType === 'CUSTOMER_REFUND' ? 'Customer pays the difference' : 'Supplier pays you back'}</span><span className="font-semibold tabular">{formatMoney(receive)}</span></div>}
        {receive > 0 && !paidBack && <div className="flex justify-between text-amber-700"><span>Still owes you (added to Loans)</span><span className="font-semibold tabular">{formatMoney(receive)}</span></div>}
        {afterGoods > 0 && <div className="flex justify-between"><span>Still to pay after the products</span><span className="font-semibold text-amber-700 tabular">{formatMoney(afterGoods)}</span></div>}
      </div>

      {receive > 0 && (
        <label className="flex items-start gap-2 text-sm text-ink-600">
          <input type="checkbox" className="mt-0.5" checked={paidBack} onChange={(e) => setPaidBack(e.target.checked)} />
          <span>They paid the {formatMoney(receive)} difference back in money now. Leave this unticked if they have not: it is then added to the Loans page as money they owe you.</span>
        </label>
      )}

      {(afterGoods > 0 || receiveCash > 0) && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {afterGoods > 0 && (
            <Field label="Also pay money now (optional)">
              <input type="number" min="0" max={afterGoods} step="0.01" className="input" value={cash} placeholder={`up to ${formatMoney(afterGoods)}`} onChange={(e) => setCash(e.target.value)} />
            </Field>
          )}
          <Field label={cashNow > 0 ? 'Paid by' : receiveCash > 0 ? 'Money back received by' : 'Paid by'}>
            <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
              {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m.charAt(0) + m.slice(1).toLowerCase()}</option>)}
            </select>
          </Field>
          {method === 'BANK' && (cashNow > 0 || receiveCash > 0) && <Field label="Bank"><BankSelect required value={bankId} onChange={setBankId} /></Field>}
        </div>
      )}
      <p className="text-xs text-ink-400">Money paid or received here is also registered on the Payments page.</p>
      <Field label="Note (optional)">
        <input maxLength={400} className="input" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <p className="text-sm text-ink-500">Still owed after this: <strong>{formatMoney(stillOwed)}</strong></p>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onClose} className="btn btn-secondary btn-sm">Cancel</button>
        <button type="submit" disabled={saving || goods + cashNow <= 0} className="btn btn-primary btn-sm">{saving ? 'Saving...' : 'Record Exchange'}</button>
      </div>
    </form>
  );
}
