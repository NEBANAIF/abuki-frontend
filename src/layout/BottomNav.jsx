import React from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { visibleSections } from '../navigation.js';
import Icon from '../components/Icon.jsx';
import { useNotificationCounts } from '../notifications/NotificationCountsContext.jsx';

// Phone-only tab bar. The bar has room for five tabs. A user with five pages or fewer sees all of them and no "More";
// with more than five they see the first four plus "More", which opens the full menu. Same permission rules as the
// sidebar, so nobody sees a tab they cannot use.
const MAX_TABS = 5;
const PREFERRED = ['/dashboard', '/pos', '/sales-history', '/inventory', '/warehouse', '/customers', '/purchases', '/finance', '/reports'];
// The admin (Super Admin) does not sell at the till, so Finance takes POS's place in the tab bar. POS stays one tap away
// under "More", and store / warehouse staff keep POS as before.
const PREFERRED_ADMIN = ['/dashboard', '/finance', '/sales-history', '/inventory', '/warehouse', '/customers', '/purchases', '/reports'];
const SHORT_LABEL = { '/sales-history': 'Sales' }; // "Sales History" is too long for a tab

export default function BottomNav({ onOpenMenu }) {
  const { hasPermission, user } = useAuth();
  const { counts } = useNotificationCounts();
  const unread = counts?.unread ?? 0;

  const allowed = visibleSections(hasPermission, user).flatMap((s) => s.items).filter((i) => i.to);
  const order = user?.role === 'SUPER_ADMIN' ? PREFERRED_ADMIN : PREFERRED;
  const preferred = order.map((to) => allowed.find((i) => i.to === to)).filter(Boolean);
  // Everything else they may open follows, so a user whose pages are not in the preferred list still gets tabs.
  const ranked = [...preferred, ...allowed.filter((i) => !preferred.includes(i))];
  const needMore = ranked.length > MAX_TABS;
  const tabs = needMore ? ranked.slice(0, MAX_TABS - 1) : ranked;
  const showMore = needMore || ranked.length === 0; // with no pages at all the menu is still the way to sign out

  return (
    <nav aria-label="Quick navigation" className="bottom-nav md:hidden">
      {tabs.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          className={({ isActive }) => `bottom-tab ${isActive ? 'is-active' : ''}`}
        >
          <span className="bottom-tab-icon">
            <Icon name={item.icon || 'dashboard'} size={20} strokeWidth={2} />
          </span>
          <span className="bottom-tab-label">{SHORT_LABEL[item.to] ?? item.label}</span>
        </NavLink>
      ))}
      {showMore && (
        <button type="button" onClick={onOpenMenu} className="bottom-tab" aria-label="Open menu">
          <span className="bottom-tab-icon">
            <Icon name="menu" size={20} strokeWidth={2} />
            {unread > 0 && <span className="bottom-tab-dot" aria-hidden="true" />}
          </span>
          <span className="bottom-tab-label">More</span>
        </button>
      )}
    </nav>
  );
}