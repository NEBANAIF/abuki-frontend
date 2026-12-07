import React, { useEffect, useState } from 'react';
import Modal from '../../components/Modal.jsx';
import { searchProducts } from '../../api/products.js';
import BankSelect from '../../components/BankSelect.jsx';
import { formatMoney } from '../../utils/format.js';

const decimal = (text) => {
  const clean = text.replace(/[^\d.]/g, '');
  const [whole, ...rest] = clean.split('.');
  return rest.length ? `${whole}.${rest.join('').slice(0, 2)}` : whole;
};
const digits = (text) => text.replace(/\D/g, '');

/**
 * BUY & SELL: the customer wants something the shop does not hold (or has run out of), so it is bought next door and sold on.
 * The item need not be registered - just type its name. A registered product can be picked too (for one that is out of
 * stock). The purchase is settled one of two ways: Pay money (the other shop is paid now) or Credit / Loan (what is owed
 * to them is recorded under My Credits & Loans, where it can later be paid or settled with products).
 */
export default function OutsideItemDialog({ open, branchId, onClose, onAdd }) {
  const [name, setName] = useState('');
  const [picked, setPicked] = useState(null);        // a registered product, when one was chosen
  const [suggestions, setSuggestions] = useState([]);
  const [quantity, setQuantity] = useState('1');
  const [bought, setBought] = useState('');          // units bought next door (empty = as many as are sold; more is allowed)
  const [price, setPrice] = useState('');
  const [cost, setCost] = useState('');
  const [settle, setSettle] = useState('PAY');     // 'PAY' = pay the other shop now, 'CREDIT' = owe it (My Credits & Loans)
  const [seller, setSeller] = useState('');
  const [payMethod, setPayMethod] = useState('CASH');   // how the other shop is paid now (Pay Money)
  const [bankId, setBankId] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) { setName(''); setPicked(null); setSuggestions([]); setQuantity('1'); setBought(''); setPrice(''); setCost(''); setSettle('PAY'); setSeller(''); setPayMethod('CASH'); setBankId(''); setError(''); }
  }, [open]);

  useEffect(() => {
    const q = name.trim();
    if (picked || q.length < 2) { setSuggestions([]); return undefined; }
    const t = setTimeout(() => {
      searchProducts({ search: q, size: 5, scope: 'SPECIFIC', branchId, requireAtBranches: branchId })
        .then((page) => setSuggestions(page.content || []))
        .catch(() => setSuggestions([]));
    }, 250);
    return () => clearTimeout(t);
  }, [name, picked, branchId]);

  const qty = Number.parseInt(quantity, 10) || 0;
  const boughtQty = Number.parseInt(bought, 10) || qty;
  const costTotal = (Number(cost) || 0) * boughtQty;
  const paidNow = settle === 'PAY' ? costTotal : 0;
  const owed = Math.max(costTotal - paidNow, 0);
  const sellTotal = (Number(price) || 0) * qty;

  const submit = (e) => {
    e.preventDefault();
    const itemName = (picked ? picked.name : name).trim();
    if (!itemName) { setError('Enter the item name.'); return; }
    if (qty < 1) { setError('Enter the quantity.'); return; }
    if (price === '' || !(Number(price) > 0)) { setError('Enter the selling price.'); return; }
    if (cost === '') { setError('Enter what you paid for each unit.'); return; }
    if (boughtQty < 1) { setError('Enter how many units you bought next door.'); return; }
    if (settle === 'CREDIT' && !seller.trim()) { setError('Enter the shop you owe, so the credit can be found under My Credits & Loans.'); return; }
    if (settle === 'PAY' && payMethod === 'BANK' && !bankId) { setError('Choose the bank you paid from.'); return; }
    onAdd({
      productId: picked ? picked.id : null,
      name: itemName,
      sku: picked ? picked.sku : 'Bought outside',
      unitPrice: Number(price), priceText: price,
      quantity: qty, quantityText: String(qty),
      outside: {
        name: itemName,
        quantity: bought === '' ? undefined : boughtQty,   // more than sold is fine: the extra stays in stock
        unitCost: Number(cost),
        sellerName: seller.trim() || undefined,
        amountPaid: settle === 'PAY' ? undefined : 0,
        paymentMethod: settle === 'PAY' ? payMethod : undefined,   // registered on the Payments page as money paid out
        bankId: settle === 'PAY' && payMethod === 'BANK' ? bankId : undefined,
      },
    });
  };

  return (
    <Modal open={open} title="Buy & sell" description="Bought it next door to sell it on. The item does not need to be registered." onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="relative">
          <span className="label">Item</span>
          {picked ? (
            <div className="flex items-center justify-between rounded-xl border border-cream-300 bg-cream-50 px-3 py-2.5 text-sm">
              <span><span className="font-medium text-ink-900">{picked.name}</span> <span className="text-ink-400">({picked.sku})</span></span>
              <button type="button" onClick={() => { setPicked(null); setBought(''); }} className="text-xs font-semibold text-red-600">Change</button>
            </div>
          ) : (
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Item name, e.g. Camera" autoFocus autoComplete="off" />
          )}
          {suggestions.length > 0 && (
            <div className="mt-1 overflow-hidden rounded-xl border border-cream-300 bg-cream-50 shadow-xs">
              <p className="px-3 pt-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400">Registered products (out of stock?)</p>
              <ul className="divide-y divide-cream-200">
                {suggestions.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => { setPicked(p); setSuggestions([]); setBought(quantity); }} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-cream-100">
                      <span>{p.name} <span className="text-ink-400">({p.sku})</span></span>
                      <span className="text-xs font-semibold text-sage-700">Use</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="period-mini">Quantity sold</span>
            <input className="input" inputMode="numeric" value={quantity} onChange={(e) => setQuantity(digits(e.target.value))} />
          </label>
          <label className="block">
            <span className="period-mini">Selling price (each)</span>
            <input className="input" inputMode="decimal" value={price} placeholder="0.00" onChange={(e) => setPrice(decimal(e.target.value))} />
          </label>
        </div>

        <div className="rounded-2xl border p-3" style={{ borderColor: 'var(--card-border)' }}>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-400">What you paid next door</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="period-mini">Cost (each)</span>
              <input className="input" inputMode="decimal" value={cost} placeholder="0.00" onChange={(e) => setCost(decimal(e.target.value))} />
            </label>
            <label className="block">
              <span className="period-mini">Units bought there</span>
              <input className="input" inputMode="numeric" value={bought} placeholder={String(qty || '')} onChange={(e) => setBought(digits(e.target.value))} />
            </label>
            {boughtQty > qty && (
              <p className="col-span-2 text-xs text-sage-700">{boughtQty - qty} extra stay in stock after this sale - search the item name in POS to sell them later.</p>
            )}
            <label className="col-span-2 block">
              <span className="period-mini">{settle === 'CREDIT' ? 'Shop you owe' : 'Shop name (optional)'}</span>
              <input className="input" value={seller} onChange={(e) => setSeller(e.target.value)} placeholder="Who sold it" autoComplete="off" />
            </label>
          </div>
          <p className="mb-1 mt-3 text-xs font-semibold uppercase tracking-wide text-ink-400">How is it settled?</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setSettle('PAY')} className={`btn btn-sm ${settle === 'PAY' ? 'btn-primary' : 'btn-secondary'}`}>Pay Money</button>
            <button type="button" onClick={() => setSettle('CREDIT')} className={`btn btn-sm ${settle === 'CREDIT' ? 'btn-primary' : 'btn-secondary'}`}>Credit / Loan</button>
          </div>
          {settle === 'PAY'
            ? (
              <div className="mt-2 space-y-2">
                <p className="text-xs text-ink-400">You pay the other shop {formatMoney(costTotal)} now (registered on the Payments page).</p>
                <div className="grid grid-cols-2 gap-2">
                  <select className="input" value={payMethod} onChange={(e) => setPayMethod(e.target.value)} aria-label="Paid by">
                    <option value="CASH">Cash</option>
                    <option value="BANK">Bank</option>
                  </select>
                  {payMethod === 'BANK' && <BankSelect value={bankId} onChange={setBankId} />}
                </div>
              </div>
            )
            : <p className="mt-2 text-sm font-semibold text-amber-700">You owe them {formatMoney(owed)} (saved under My Credits &amp; Loans)</p>}
        </div>

        <div className="flex justify-between rounded-xl bg-cream-100/70 px-3 py-2 text-sm text-ink-600">
          <span>Sale total <span className="font-semibold text-ink-900 tabular">{formatMoney(sellTotal)}</span></span>
          <span>Profit <span className="font-semibold text-ink-900 tabular">{formatMoney(sellTotal - (Number(cost) || 0) * qty)}</span></span>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="btn btn-secondary">Cancel</button>
          <button type="submit" className="btn btn-primary">Add to cart</button>
        </div>
      </form>
    </Modal>
  );
}
