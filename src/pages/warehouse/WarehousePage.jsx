import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getWarehouseEntry } from '../../api/warehouse.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useBranchScope } from '../../branch/BranchContext.jsx';
import Icon from '../../components/Icon.jsx';
import StockTab from './StockTab.jsx';
import EntriesList from './EntriesList.jsx';
import SettleDialog from './SettleDialog.jsx';

/**
 * WAREHOUSE
 *  - Stock (WAREHOUSE_LOG): what is on the shelf; tap Receive / Give out. Quantities only - the operator sees no
 *    prices, costs or customers anywhere on this page.
 *  - Log (WAREHOUSE_LOG): everything recorded, newest first.
 *  - To settle (WAREHOUSE_SETTLE): the admin turns each "given out" entry into sales - which customer, what price, paid
 *    or on loan.
 */
export default function WarehousePage() {
  const { hasPermission, user } = useAuth();
  const { scope, specificBranchId, isSuperAdmin, branches } = useBranchScope();
  const [params, setParams] = useSearchParams();
  const canLog = hasPermission('WAREHOUSE_LOG');
  const canSettle = hasPermission('WAREHOUSE_SETTLE');

  const tabs = [
    canLog && { key: 'stock', label: 'Stock' },
    (canLog || canSettle) && { key: 'log', label: 'Log' },
    canSettle && { key: 'settle', label: 'To settle' },
  ].filter(Boolean);
  const wantedTab = params.get('tab');
  const [tab, setTab] = useState(tabs.some((t) => t.key === wantedTab) ? wantedTab : tabs[0]?.key);
  const [refreshKey, setRefreshKey] = useState(0);
  const [notice, setNotice] = useState('');
  const [settling, setSettling] = useState(null);

  // Coming from a "warehouse gave out stock" notification: open the settle step for that entry.
  const entryParam = params.get('entry');
  useEffect(() => {
    if (!entryParam || !canSettle) return;
    getWarehouseEntry(entryParam)
      .then((e) => { if (e.unsettledQuantity > 0) setSettling(e); else setNotice('This entry is already settled.'); })
      .catch(() => setNotice('That entry could not be opened.'))
      .finally(() => setParams({}, { replace: true }));
  }, [entryParam]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!notice) return undefined; const t = setTimeout(() => setNotice(''), 4500); return () => clearTimeout(t); }, [notice]);

  // A user tied to one warehouse (the operator) always works on it. A Super Admin must pick a warehouse first.
  const branchId = scope === 'SPECIFIC' ? specificBranchId : undefined;
  const needsBranch = isSuperAdmin && scope !== 'SPECIFIC';
  const bump = () => setRefreshKey((k) => k + 1);

  // Only warehouse branches have a warehouse page. A store branch picked in the admin's branch filter - or a user who
  // works at a store - gets an explanation instead of an empty or broken page.
  const picked = scope === 'SPECIFIC' ? (branches || []).find((b) => b.id === specificBranchId) : null;
  const storePicked = Boolean(picked && picked.type !== 'WAREHOUSE');
  const storeUser = !isSuperAdmin && user && !String(user.role || '').startsWith('WAREHOUSE');
  if (storePicked || storeUser) {
    return (
      <div>
        <h1 className="page-title">Warehouse</h1>
        <p className="mt-4 rounded-2xl border border-cream-200 bg-cream-50 p-5 text-sm text-ink-600">
          {storeUser
            ? 'Your branch is a store, so the Warehouse page is not available to you.'
            : 'The Warehouse page is only for warehouse branches. Choose a warehouse in the branch selector at the top.'}
        </p>
      </div>
    );
  }

  const recorded = (entry) => {
    // Recording only sends a request: the stock changes once the admin approves it.
    setNotice(`${entry.type === 'RECEIVE' ? 'Receipt' : 'Give-out'} sent for approval: ${entry.quantity} ${entry.unit || ''} — ${entry.productName}`.replace(/\s+—/, ' —'));
    bump();
  };

  return (
    <div>
      <div className="mb-4">
        <h1 className="page-title">Warehouse</h1>
        <p className="page-subtitle">
          {canLog ? 'Record stock that comes in and stock that goes out. Quantities only.' : 'Turn stock that was given out into sales.'}
        </p>
      </div>

      <div className="mb-4 inline-flex w-full rounded-2xl border p-1 sm:w-auto" style={{ borderColor: 'var(--card-border)', background: 'var(--card-bg)' }} role="tablist">
        {tabs.map((t) => (
          <button
            key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
            className="flex-1 rounded-xl px-4 py-2 text-sm font-semibold transition sm:flex-none"
            style={tab === t.key ? { background: 'var(--sidebar)', color: '#fff' } : { color: 'var(--text)' }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {notice && (
        <div role="status" className="mb-3 flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 px-3.5 py-2.5 text-sm font-medium text-green-800">
          <Icon name="check" size={16} /> {notice}
        </div>
      )}

      {tab === 'stock' && (
        needsBranch
          ? <p className="rounded-xl border border-cream-200 bg-cream-50 p-4 text-sm text-ink-600">Choose a warehouse in the branch selector at the top to record stock.</p>
          : <StockTab branchId={branchId} refreshKey={refreshKey} onRecorded={recorded} />
      )}
      {tab === 'log' && <EntriesList canSettle={canSettle} onSettle={setSettling} refreshKey={refreshKey} showSettlement />}
      {tab === 'settle' && <EntriesList fixedType="ISSUE" defaultSettlement="OPEN" showSettlement canSettle onSettle={setSettling} refreshKey={refreshKey} />}

      <SettleDialog entry={settling} onClose={() => setSettling(null)} onSettled={bump} />
    </div>
  );
}
