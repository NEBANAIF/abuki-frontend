import React, { useState } from 'react';
import { createCustomerReturn } from '../../api/returns.js';
import { searchProducts } from '../../api/products.js';
import BankSelect from '../../components/BankSelect.jsx';
import { extractErrorMessage } from '../../api/client.js';
import { formatMoney } from '../../utils/format.js';

/**
 * Spec section 21: select the sale, select returned items, validate,
 * restock if appropriate. Operates at the SaleBatchAllocation level (not
 * a bare product+quantity), since that's what the backend actually
 * validates against (see CustomerReturnItem's own extensive rationale) -
 * one row per allocation line the sale drew from, each independently
 * capped at what's still returnable on that exact line.
 *
 * The customer can be made whole three ways: Money Refund, Same Product Exchange, Different Product Exchange.
 * Whatever is not settled at once (a later or partial refund, products to be given later) is registered as an OPEN
 * obligation in My Credits & Loans, due on the expected date, and settled there until it closes.
 */
const SETTLE_OPTIONS = [
  { key: 'MONEY_REFUND', label: 'Money Refund' },
  { key: 'EXCHANGE_SAME', label: 'Same Product Exchange' },
  { key: 'EXCHANGE_DIFFERENT', label: 'Different Product Exchange' },
];
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const blankLine = (k) => ({ key: k, product: null, search: '', suggestions: [], qty: '1', unitValue: '' });

export default function CustomerReturnDialog({ sale, onClose, onCompleted }) {
  const allocations = sale.items.flatMap((item) =>
    item.allocations.map((allocation) => ({ ...allocation, item })),
  );

  const [selections, setSelections] = useState(() =>
    Object.fromEntries(
      allocations.map((a) => [
        a.id,
        { quantity: 0, restock: true },
      ]),
    ),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [settle, setSettle] = useState('MONEY_REFUND');
  const [refundNow, setRefundNow] = useState('');          // money paid back now ('' = all of it)
  const [expectedDate, setExpectedDate] = useState('');
  const [method, setMethod] = useState('CASH');
  const [bankId, setBankId] = useState('');
  const [giveQty, setGiveQty] = useState({});              // same product: productId -> units given now
  const [diffLines, setDiffLines] = useState([blankLine('d0')]);
  const [cashNow, setCashNow] = useState('');              // exchange: money paid now toward what is still owed

  function updateSelection(key, patch) {
    setSelections((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));
  }

  const itemsToReturn = allocations
    .map((a) => {
      const key = a.id;
      const sel = selections[key];
      return sel.quantity > 0
        ? { saleBatchAllocationId: a.id, quantity: sel.quantity, restock: sel.restock, label: a }
        : null;
    })
    .filter(Boolean);

  const totalRefund = itemsToReturn.reduce(
    (sum, i) => sum + (i.label.unitPrice ?? i.label.item.unitPrice) * i.quantity,
    0,
  );

  // ---- how the customer is made whole
  // Part of the refund is covered by shrinking what the customer still owes on a credit sale; only the rest is owed to them.
  const loanCover = Math.min(totalRefund, Number(sale.remainingAmount) || 0);
  const owed = round2(totalRefund - loanCover);
  const returnedProducts = Object.values(itemsToReturn.reduce((acc, i) => {
    const pid = i.label.item.productId;
    const price = i.label.unitPrice ?? i.label.item.unitPrice;
    const cur = acc[`${pid}@${price}`] || { productId: pid, name: i.label.item.productName, unitPrice: price, qty: 0 };
    cur.qty += i.quantity;
    acc[`${pid}@${price}`] = cur;
    return acc;
  }, {}));
  // same product: by default give back as much as the refund covers
  let budget = owed;
  const sameGiven = Object.fromEntries(returnedProducts.map((p) => {
    const key = `${p.productId}@${p.unitPrice}`;
    const fit = Math.min(p.qty, Math.floor(budget / p.unitPrice));
    const g = giveQty[key] !== undefined ? Math.min(p.qty, Math.max(0, Number(giveQty[key]) || 0)) : fit;
    budget -= g * p.unitPrice;
    return [key, g];
  }));
  const sameValue = round2(returnedProducts.reduce((sum, p) => sum + sameGiven[`${p.productId}@${p.unitPrice}`] * p.unitPrice, 0));
  const diffValue = round2(diffLines.reduce((sum, l) => sum + (Number(l.qty) || 0) * (Number(l.unitValue) || 0), 0));
  const goodsValue = settle === 'EXCHANGE_SAME' ? sameValue : settle === 'EXCHANGE_DIFFERENT' ? diffValue : 0;
  const appliedGoods = Math.min(goodsValue, owed);
  const customerPays = round2(Math.max(goodsValue - owed, 0));      // a dearer different product: the customer pays the rest
  const afterGoods = round2(owed - appliedGoods);
  const refundNowEff = refundNow === '' ? owed : Math.min(Number(refundNow) || 0, owed);
  const cashNowEff = Math.min(Number(cashNow) || 0, afterGoods);
  const stillOwed = settle === 'MONEY_REFUND' ? round2(owed - refundNowEff) : round2(afterGoods - cashNowEff);
  const moneyMoves = settle === 'MONEY_REFUND' ? refundNowEff > 0 : cashNowEff > 0 || customerPays > 0;
  const borrowedBack = new Set(returnedProducts.map((p) => p.productId));

  function patchDiff(key, p) {
    setDiffLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));
  }
  function searchDiff(key, text) {
    patchDiff(key, { search: text, product: null, suggestions: [] });
    if (text.trim().length < 2) return;
    searchProducts({ search: text.trim(), size: 5, scope: 'SPECIFIC', branchId: sale.branchId, requireAtBranches: sale.branchId })
      .then((page) => patchDiff(key, { suggestions: (page.content || []).filter((pr) => !borrowedBack.has(pr.id)) }))
      .catch(() => {});
  }

  async function handleSubmit() {
    if (itemsToReturn.length === 0) {
      setError('Enter a quantity for at least one item.');
      return;
    }
    if (settle === 'EXCHANGE_DIFFERENT' && diffLines.some((l) => (Number(l.qty) || 0) > 0 && (!l.product || l.unitValue === ''))) {
      setError('Pick each product to give and enter its value.');
      return;
    }
    if (stillOwed > 0 && !expectedDate) {
      setError('Set the expected refund / exchange date for what is not settled now.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      let exchangeLines;
      if (settle === 'EXCHANGE_SAME') {
        exchangeLines = returnedProducts
          .filter((p) => sameGiven[`${p.productId}@${p.unitPrice}`] > 0)
          .map((p) => ({ productId: p.productId, quantity: sameGiven[`${p.productId}@${p.unitPrice}`] }));
      } else if (settle === 'EXCHANGE_DIFFERENT') {
        exchangeLines = diffLines.filter((l) => l.product && (Number(l.qty) || 0) > 0)
          .map((l) => ({ productId: l.product.id, quantity: Number(l.qty), unitValue: Number(l.unitValue) }));
      }
      const result = await createCustomerReturn({
        saleId: sale.id,
        items: itemsToReturn.map(({ saleBatchAllocationId, quantity, restock }) => ({
          saleBatchAllocationId,
          quantity,
          restock,
        })),
        settlementType: settle,
        expectedDate: expectedDate || undefined,
        // a plain refund paid in full sends nothing (= all of it now)
        refundNow: settle === 'MONEY_REFUND' ? (refundNowEff < owed ? refundNowEff : undefined) : (cashNowEff > 0 ? cashNowEff : undefined),
        paymentMethod: moneyMoves ? method : undefined,
        bankId: moneyMoves && method === 'BANK' ? bankId : undefined,
        exchangeLines,
      });
      onCompleted(result);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-ink-900/55 p-0 backdrop-blur-[2px] animate-fade-in sm:items-center sm:p-4">
      <div className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-cream-50 p-5 shadow-overlay animate-scale-in sm:max-w-lg sm:rounded-xl">
        <h2 className="text-base font-semibold text-ink-900">Process return - {sale.saleNumber}</h2>
        <p className="mt-1 text-sm text-ink-500">
          Enter how many units to return per line. Uncheck "Restock" for damaged or defective items.
        </p>

        <div className="mt-4 space-y-3">
          {allocations.map((a) => {
            const key = a.id;
            const sel = selections[key];
            const alreadyReturned = a.returnedQuantity || 0;
            const maxQty = a.quantityAllocated - alreadyReturned;   // what is still returnable on this line
            return (
              <div key={key} className="rounded-lg border border-cream-300 p-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-slate-800">{a.item.productName}</p>
                    <p className="text-xs text-ink-400">
                      Batch {a.batchNumber} · sold {a.quantityAllocated} @ {formatMoney(a.item.unitPrice)}{alreadyReturned > 0 ? ` · ${alreadyReturned} already returned` : ''}
                    </p>
                  </div>
                </div>
                <div className="mt-2 flex items-center gap-3">
                  <input
                    type="number"
                    min="0"
                    max={maxQty}
                    value={sel.quantity}
                    onChange={(e) =>
                      updateSelection(key, { quantity: Math.min(maxQty, Math.max(0, Number(e.target.value) || 0)) })
                    }
                    className="input w-20"
                  />
                  <label className="flex items-center gap-1.5 text-xs text-ink-600">
                    <input
                      type="checkbox"
                      checked={sel.restock}
                      onChange={(e) => updateSelection(key, { restock: e.target.checked })}
                    />
                    Restock
                  </label>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-cream-200 pt-3 text-sm font-medium">
          <span>Estimated refund</span>
          <span>{formatMoney(totalRefund)}</span>
        </div>
        {loanCover > 0 && (
          <p className="mt-1 text-xs text-ink-400">{formatMoney(loanCover)} of it just lowers what the customer still owes on this sale; {formatMoney(owed)} is owed to the customer.</p>
        )}

        {owed > 0 && (
          <div className="mt-4 space-y-3 border-t border-cream-200 pt-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">How is the customer settled?</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {SETTLE_OPTIONS.map((o) => (
                <button key={o.key} type="button" onClick={() => setSettle(o.key)} className={`btn btn-sm !h-auto !whitespace-normal py-2 leading-tight ${settle === o.key ? 'btn-primary' : 'btn-secondary'}`}>{o.label}</button>
              ))}
            </div>

            {settle === 'MONEY_REFUND' && (
              <label className="block"><span className="mb-1 block text-xs font-medium text-ink-500">Refund now (full or partial)</span>
                <input type="number" min="0" max={owed} step="0.01" className="input" value={refundNow} placeholder={formatMoney(owed)} onChange={(e) => setRefundNow(e.target.value)} />
              </label>
            )}

            {settle === 'EXCHANGE_SAME' && (
              <div className="space-y-2">
                {returnedProducts.map((p) => {
                  const key = `${p.productId}@${p.unitPrice}`;
                  return (
                    <div key={key} className="grid grid-cols-[1fr_6rem] items-end gap-2 rounded-lg border border-cream-300 p-2.5">
                      <div className="text-sm"><p className="font-medium text-ink-900">{p.name}</p><p className="text-xs text-ink-400">{p.qty} came back @ {formatMoney(p.unitPrice)}</p></div>
                      <label className="block"><span className="mb-1 block text-xs font-medium text-ink-500">Give now</span>
                        <input type="number" min="0" max={p.qty} className="input" value={giveQty[key] ?? sameGiven[key]} onChange={(e) => setGiveQty((g) => ({ ...g, [key]: e.target.value }))} />
                      </label>
                    </div>
                  );
                })}
              </div>
            )}

            {settle === 'EXCHANGE_DIFFERENT' && (
              <div className="space-y-2">
                {diffLines.map((l) => (
                  <div key={l.key} className="space-y-2 rounded-lg border border-cream-300 p-2.5">
                    <label className="block"><span className="mb-1 block text-xs font-medium text-ink-500">Product to give</span>
                      <input className="input" value={l.search} placeholder="Search products…" autoComplete="off" onChange={(e) => searchDiff(l.key, e.target.value)} />
                    </label>
                    {l.suggestions.length > 0 && (
                      <ul className="divide-y divide-cream-200 overflow-hidden rounded-xl border border-cream-300 bg-cream-50">
                        {l.suggestions.map((pr) => (
                          <li key={pr.id}>
                            <button type="button" onClick={() => patchDiff(l.key, { product: pr, search: pr.name, suggestions: [] })} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-cream-100">
                              <span>{pr.name} <span className="text-ink-400">({pr.sku})</span></span>
                              <span className="text-xs text-ink-400">{pr.availableStock ?? 0} in stock</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block"><span className="mb-1 block text-xs font-medium text-ink-500">Quantity</span>
                        <input type="number" min="1" className="input" value={l.qty} onChange={(e) => patchDiff(l.key, { qty: e.target.value })} /></label>
                      <label className="block"><span className="mb-1 block text-xs font-medium text-ink-500">Value each</span>
                        <input type="number" min="0" step="0.01" className="input" value={l.unitValue} onChange={(e) => patchDiff(l.key, { unitValue: e.target.value })} /></label>
                    </div>
                  </div>
                ))}
                <button type="button" onClick={() => setDiffLines((ls) => [...ls, blankLine(`d${ls.length}-${Date.now()}`)])} className="text-xs font-semibold text-sage-700">+ Add another product</button>
              </div>
            )}

            {settle !== 'MONEY_REFUND' && (
              <div className="space-y-1 rounded-xl bg-cream-100/70 px-3 py-2 text-sm text-ink-600">
                <div className="flex justify-between"><span>Value of products given</span><span className="font-semibold text-ink-900">{formatMoney(goodsValue)}</span></div>
                {customerPays > 0 && <div className="flex justify-between text-sage-700"><span>Customer pays the difference</span><span className="font-semibold">{formatMoney(customerPays)}</span></div>}
                {afterGoods > 0 && <div className="flex justify-between"><span>Still owed to the customer</span><span className="font-semibold text-amber-700">{formatMoney(afterGoods)}</span></div>}
              </div>
            )}
            {settle !== 'MONEY_REFUND' && afterGoods > 0 && (
              <label className="block"><span className="mb-1 block text-xs font-medium text-ink-500">Also refund money now (optional)</span>
                <input type="number" min="0" max={afterGoods} step="0.01" className="input" value={cashNow} placeholder={`up to ${formatMoney(afterGoods)}`} onChange={(e) => setCashNow(e.target.value)} />
              </label>
            )}

            {moneyMoves && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block"><span className="mb-1 block text-xs font-medium text-ink-500">{customerPays > 0 && cashNowEff === 0 ? 'Difference received by' : 'Money paid by'}</span>
                  <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}><option value="CASH">CASH</option><option value="BANK">BANK</option></select>
                </label>
                {method === 'BANK' && <div className="block"><span className="mb-1 block text-xs font-medium text-ink-500">Bank</span><BankSelect required value={bankId} onChange={setBankId} /></div>}
              </div>
            )}

            <label className="block"><span className="mb-1 block text-xs font-medium text-ink-500">Expected refund / exchange date{stillOwed > 0 ? '' : ' (optional)'}</span>
              <input type="date" className="input" value={expectedDate} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setExpectedDate(e.target.value)} />
            </label>
            {stillOwed > 0 && (
              <p className="text-xs text-amber-700">{formatMoney(stillOwed)} is not settled now - it is saved as an open refund under My Credits &amp; Loans until it is paid or exchanged.</p>
            )}
          </div>
        )}

        {error && <p className="mt-3 alert alert-error">{error}</p>}

        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} disabled={submitting} className="input w-auto">
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="btn btn-primary btn-sm"
          >
            {submitting ? 'Processing...' : 'Process Return'}
          </button>
        </div>
      </div>
    </div>
  );
}
