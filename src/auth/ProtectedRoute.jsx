import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';
import LoadingState from '../components/LoadingState.jsx';

/**
 * requiredPermission is a UI-convenience gate only (hides a nav link /
 * shows a friendly message) - it is NOT the source of authorization.
 * Every real enforcement happens server-side via @PreAuthorize; a user
 * who bypasses this and calls the API directly still gets a 403 there.
 */
/**
 * requiredPermission is a UI-convenience gate only (hides a nav link /
 * shows a friendly message) - it is NOT the source of authorization.
 * Every real enforcement happens server-side via @PreAuthorize; a user
 * who bypasses this and calls the API directly still gets a 403 there.
 *
 * Accepts a single permission string OR an array (OR semantics) - several
 * backend endpoints authorize on more than one permission (e.g. Customers:
 * SALES_VIEW or POS_ACCESS), and gating on only one of them here would
 * incorrectly block a user the backend would actually let through.
 */
export default function ProtectedRoute({ children, requiredPermission }) {
  const { status, user, hasPermission } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return <LoadingState label="Checking your session..." />;
  }

  if (status === 'anonymous' || !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  const permissions = Array.isArray(requiredPermission) ? requiredPermission : requiredPermission ? [requiredPermission] : [];
  const allowed = permissions.length === 0 || permissions.some((p) => hasPermission(p));

  if (!allowed) {
    // A page this person cannot open (a remembered address from someone else's session, an old bookmark, a home-screen
    // shortcut to /dashboard...) is not a dead end: send them to the first page their role does allow. Home ("/") only
    // ever picks a page they can open, so this cannot loop; if they have no page at all, Home says so itself.
    return <Navigate to="/" replace />;
  }

  return children;
}
