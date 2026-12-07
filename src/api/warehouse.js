import apiClient from './client.js';

/** GET /api/warehouse/products - the warehouse's products with the units on the shelf (no prices). Paged + searchable. */
export function listWarehouseProducts({ branchId, search, page = 0, size = 20 } = {}) {
  return apiClient
    .get('/warehouse/products', { params: { branchId, search: search || undefined, page, size } })
    .then((res) => res.data);
}

/** POST /api/warehouse/receive - { branchId?, productId, quantity, note? }: stock came in. */
export function recordReceive(body) {
  return apiClient.post('/warehouse/receive', body).then((res) => res.data);
}

/** POST /api/warehouse/issue - { branchId?, productId, quantity, note? }: stock was given out (settled into sales later). */
export function recordIssue(body) {
  return apiClient.post('/warehouse/issue', body).then((res) => res.data);
}

/**
 * GET /api/warehouse/entries - the log, newest first, server-paged.
 * type: RECEIVE | ISSUE; settlement: OPEN | SETTLED (given-out entries only); from/to: 'YYYY-MM-DD'.
 */
export function listWarehouseEntries({ scope = 'ALL', branchId, type, settlement, search, from, to, page = 0, size = 20 } = {}) {
  return apiClient
    .get('/warehouse/entries', {
      params: { scope, branchId, type: type || undefined, settlement: settlement || undefined, search: search || undefined, from: from || undefined, to: to || undefined, page, size },
    })
    .then((res) => res.data);
}

/**
 * POST /api/warehouse/entries/{id}/settle - turn (part of) a given-out entry into sales.
 * body: { saleDate?, lines: [{ customerId?, customerName?, quantity, unitPrice, amountPaid?, paymentMethod?, bankId? }] }
 * -> { entry, saleNumbers }
 */
export function settleWarehouseEntry(id, body) {
  return apiClient.post(`/warehouse/entries/${id}/settle`, body).then((res) => res.data);
}

/**
 * POST /api/warehouse/entries/{id}/approve - the admin accepts a received / given-out request (WAREHOUSE_SETTLE).
 * A receipt adds its stock now, at the cost the admin gives; a give-out moves no stock - it is settled into sales next (stock leaves as each sale is made).
 */
export function approveWarehouseEntry(id, costPrice) {
  // costPrice: the cost per unit the admin gives received stock (the operator enters none). Not used for a give-out.
  return apiClient.post(`/warehouse/entries/${id}/approve`, costPrice != null ? { costPrice } : {}).then((res) => res.data);
}

/** POST /api/warehouse/entries/{id}/reject - the admin discards a request; its stock never moves. */
export function rejectWarehouseEntry(id) {
  return apiClient.post(`/warehouse/entries/${id}/reject`).then((res) => res.data);
}

/** GET /api/warehouse/entries/{id} - one log line (the notification's Settle button opens it). */
export function getWarehouseEntry(id) {
  return apiClient.get(`/warehouse/entries/${id}`).then((res) => res.data);
}
