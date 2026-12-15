// The single list of pages and what each one needs. Used by the router (App.jsx) to
// guard a route AND by the sidebar to hide links the user cannot open, so the two can
// never disagree. `permissions` is OR: holding any one of them opens the page. Which
// role holds which permission is set on the Roles & Permissions page. `icon` names an
// entry in components/Icon.jsx and is used by the sidebar only.
export const NAV_SECTIONS = [
  {
    label: 'Main',
    items: [
      { label: 'Dashboard', to: '/dashboard', icon: 'dashboard', permissions: ['DASHBOARD_VIEW'] },
      { label: 'Branches', to: '/branches', icon: 'branches', permissions: ['BRANCH_MANAGE'] },
      { label: 'Branch Products', to: '/branch-products', icon: 'check', permissions: ['BRANCH_MANAGE'] },
      { label: 'Notifications', to: '/notifications', icon: 'bell', permissions: ['ACTIVITY_VIEW'] },
    ],
  },
  {
    label: 'Sales',
    items: [
      { label: 'POS', to: '/pos', icon: 'pos', permissions: ['POS_ACCESS'] },
      { label: 'Sales History', to: '/sales-history', icon: 'sales', permissions: ['SALES_VIEW'] },
      { label: 'Customers', to: '/customers', icon: 'customers', permissions: ['CUSTOMER_VIEW', 'POS_ACCESS'] },
      { label: 'Loans', to: '/loans', icon: 'loans', permissions: ['LOAN_VIEW'] },
      // Customer returns list needs RETURN_VIEW; supplier returns open for the purchasing switches.
      { label: 'Returns', to: '/returns', icon: 'returns', permissions: ['RETURN_VIEW', 'PURCHASE_RECEIVE', 'SUPPLIER_MANAGE'] },
    ],
  },
  {
    label: 'Inventory',
    items: [
      { label: 'Inventory', to: '/inventory', icon: 'inventory', permissions: ['INVENTORY_VIEW', 'PRODUCT_VIEW'] },
      { label: 'Batches', to: '/batches', icon: 'batches', permissions: ['BATCH_VIEW'] },
      // The warehouse operator's page (record stock in/out - quantities only) and the admin's "settle into sales" tab.
      { label: 'Warehouse', to: '/warehouse', icon: 'building', permissions: ['WAREHOUSE_LOG', 'WAREHOUSE_SETTLE'], workplace: 'WAREHOUSE' },
      { label: 'Transfers', to: '/transfers', icon: 'transfers', permissions: ['TRANSFER_REQUEST', 'TRANSFER_SHIP', 'TRANSFER_RECEIVE', 'TRANSFER_CONFIRM', 'TRANSFER_ADMIN_APPROVE', 'TRANSFER_VIEW'] },
      { label: 'Stock History', to: '/stock-history', icon: 'history', permissions: ['STOCK_HISTORY_VIEW'] },
    ],
  },
  {
    label: 'Purchasing',
    items: [
      { label: 'Suppliers', to: '/suppliers', icon: 'suppliers', permissions: ['SUPPLIER_MANAGE', 'PURCHASE_CREATE'] },
      // One entry: the page combines creating orders with the full order list (history).
      { label: 'Purchases', to: '/purchases', icon: 'purchases', permissions: ['PURCHASE_CREATE', 'PURCHASE_RECEIVE'] },
    ],
  },
  {
    label: 'Finance',
    items: [
      { label: 'Finance', to: '/finance', icon: 'finance', permissions: ['FINANCE_VIEW'] },
      { label: 'Expenses', to: '/expenses', icon: 'expenses', permissions: ['EXPENSE_CREATE', 'EXPENSE_VIEW'] },
      { label: 'Payments', to: '/payments', icon: 'payments', permissions: ['PAYMENT_VIEW'] },
      { label: 'My Credits & Loans', to: '/debts', icon: 'loans', permissions: ['DEBT_VIEW'] },
    ],
  },
  {
    label: 'Reports',
    items: [
      // One entry: the page covers products, growth and branch comparison.
      { label: 'Reports', to: '/reports', icon: 'reports', permissions: ['REPORT_VIEW'] },
    ],
  },
  {
    label: 'Administration',
    items: [
      { label: 'Users', to: '/users', icon: 'users', permissions: ['USER_MANAGE'] },
      { label: 'Roles & Permissions', to: '/roles', icon: 'roles', permissions: ['USER_MANAGE'] },
      { label: 'Settings', to: '/settings', icon: 'settings', permissions: ['SETTINGS_MANAGE'] },
    ],
  },
];

/** path -> permissions needed, derived from the list above. */
export const ROUTE_PERMISSIONS = Object.fromEntries(
  NAV_SECTIONS.flatMap((section) => section.items.map((item) => [item.to, item.permissions])),
);

/**
 * `workplace: 'WAREHOUSE'` pages are for warehouse branches only: a user tied to a store (a store-type role) never sees
 * them, even if their role has the permission. The Super Admin is not tied to a branch, so it is decided by the branch
 * chosen on the page itself.
 */
export function worksAt(user, workplace) {
  if (!workplace || !user || user.role === 'SUPER_ADMIN') return true;
  return String(user.role || '').startsWith(workplace);
}

function canOpen(item, hasPermission, user) {
  if (!worksAt(user, item.workplace)) return false;
  return item.permissions.length === 0 || item.permissions.some((p) => hasPermission(p));
}

/** The sections and links this user may see; a section with no links left is dropped. */
export function visibleSections(hasPermission, user) {
  return NAV_SECTIONS
    .map((section) => ({ ...section, items: section.items.filter((item) => canOpen(item, hasPermission, user)) }))
    .filter((section) => section.items.length > 0);
}

/**
 * Can this user open this address? Pages that are not in the menu (a detail page under a menu page, such as
 * /dashboard/revenue) follow the nearest menu page above them; an address that belongs to no menu page is left alone.
 */
export function canOpenPath(path, hasPermission, user) {
  const items = NAV_SECTIONS.flatMap((s) => s.items).filter((i) => i.to);
  const exact = items.find((i) => i.to === path);
  const parent = exact || items
    .filter((i) => path.startsWith(`${i.to}/`))
    .sort((a, b) => b.to.length - a.to.length)[0];
  return parent ? canOpen(parent, hasPermission, user) : true;
}

/** Where to send someone who has just logged in: the first page they can open, or null if none. */
export function firstAllowedPath(hasPermission, user) {
  for (const section of NAV_SECTIONS) {
    for (const item of section.items) {
      if (canOpen(item, hasPermission, user)) return item.to;
    }
  }
  return null;
}
