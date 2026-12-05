import React, { useEffect, useState } from 'react';
import Modal from '../../components/Modal.jsx';
import Icon from '../../components/Icon.jsx';
import { recordIssue, recordReceive } from '../../api/warehouse.js';
import { extractErrorMessage } from '../../api/client.js';

const CHIPS = [1, 5, 10, 50];

/**
 * Record stock received or given out for ONE product. Quantity and an optional note - nothing else:
 * the warehouse operator never enters or sees a price.
 */
export default function MovementDialog({ mode, product, branchId, onClose, onDone }) {
  const receive = mode === 'receive';
  const [quantity, setQuantity] = useState('');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { setQuantity(''); setName(''); setNote(''); setError(''); }, [product?.id, mode]);

  const qty = Number.parseInt(quantity, 10) || 0;
  const tooMany = !receive && product && qty > product.quantity;
  const step = (n) => setQuantity(String(Math.max(0, qty + n)));

  const submit = async (e) => {
    e.preventDefault();
    if (qty < 1) { setError('Enter how many units.'); return; }
    if (tooMany) { setError(`Only ${product.quantity} on the shelf.`); return; }
    setBusy(true);
    setError('');
    try {
      const body = { branchId: branchId || undefined, productId: product.id, quantity: qty, note: note.trim() || undefined, name: receive ? undefined : (name.trim() || undefined) };
      const entry = receive ? await recordReceive(body) : await recordIssue(body);
      onDone(entry);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={Boolean(product)} title={receive ? 'Receive stock' : 'Give out stock'} onClose={onClose}>
      {product && (
        <form onSubmit={submit} className="space-y-4">
          <div className="rounded-2xl border border-cream-200 bg-cream-50/70 px-4 py-3">
            <p className="text-base font-semibold text-ink-900">{product.name}</p>
            <p className="text-xs text-ink-400">
              {product.sku} · On the shelf: <span className="font-semibold text-ink-700">{product.quantity}</span> {product.unit}
            </p>
          </div>

          <div>
            <span className="label">{receive ? 'How many received?' : 'How many given out?'}</span>
            <div className="mt-1 flex items-center gap-2">
              <button type="button" onClick={() => step(-1)} className="btn btn-secondary h-14 w-14 shrink-0 text-2xl" aria-label="Less">−</button>
              <input
                type="number" inputMode="numeric" min="0" autoFocus
                value={quantity} onChange={(e) => setQuantity(e.target.value)}
                className="input h-14 min-w-0 flex-1 text-center text-3xl font-bold tabular"
                placeholder="0" aria-label="Quantity"
              />
              <button type="button" onClick={() => step(1)} className="btn btn-secondary h-14 w-14 shrink-0 text-2xl" aria-label="More">+</button>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {CHIPS.map((n) => (
                <button key={n} type="button" onClick={() => step(n)} className="rounded-full border border-cream-300 bg-cream-50 px-3.5 py-1.5 text-sm font-semibold text-ink-700 active:scale-95">
                  +{n}
                </button>
              ))}
            </div>
            {tooMany && <p className="mt-2 text-sm text-red-600">Only {product.quantity} on the shelf.</p>}
          </div>

          {!receive && (
            <label className="block">
              <span className="label">Name (optional)</span>
              <input type="text" maxLength={200} className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Who took it" autoComplete="off" />
            </label>
          )}

          <label className="block">
            <span className="label">Note (optional)</span>
            <textarea
              rows={2} maxLength={500} className="input" value={note} onChange={(e) => setNote(e.target.value)}
              placeholder={receive ? 'Supplier, truck or reference' : 'Truck or reference'}
            />
          </label>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={onClose} className="btn btn-secondary">Cancel</button>
            <button type="submit" disabled={busy || qty < 1 || tooMany} className={`btn ${receive ? 'btn-success' : 'btn-primary'}`}>
              <Icon name={receive ? 'plus' : 'check'} size={16} />
              {busy ? 'Saving...' : 'Send for approval'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
