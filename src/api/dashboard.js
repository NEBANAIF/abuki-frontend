import apiClient from './client.js';

/** scope: 'ALL' | 'STORES' | 'WAREHOUSES' | 'SPECIFIC'; from/to: 'YYYY-MM-DD' strings, both optional (server defaults to today). */
export function fetchDashboardSummary({ scope = 'ALL', branchId, from, to } = {}) {
  return apiClient
    .get('/dashboard/summary', { params: { scope, branchId, from, to } })
    .then((res) => res.data);
}

/** The working behind the Revenue figure for a period: sales, discounts, refunds by day, with the products sold. */
export function fetchRevenueBreakdown({ scope = 'ALL', branchId, from, to } = {}) {
  return apiClient
    .get('/dashboard/revenue-breakdown', { params: { scope, branchId, from, to } })
    .then((res) => res.data);
}
