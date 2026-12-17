import apiClient from './client.js';

/** The business's own credits and loans (money it owes). Separate from customer loans (api/loans.js). */
export function searchDebts({ scope = 'ALL', branchId, type, status, outstandingOnly, overdueOnly, search, page = 0, size = 20 } = {}) {
  return apiClient
    .get('/debts', { params: { scope, branchId, type, status, outstandingOnly, overdueOnly, search, page, size } })
    .then((res) => res.data);
}

export function getDebtSummary({ scope = 'ALL', branchId } = {}) {
  return apiClient.get('/debts/summary', { params: { scope, branchId } }).then((res) => res.data);
}

export function getDebt(id) {
  return apiClient.get(`/debts/${id}`).then((res) => res.data);
}

/** payload: { lenderName, debtType, description, principalAmount, interestAmount, startDate, dueDate, notes } */
export function createDebt(payload) {
  return apiClient.post('/debts', payload).then((res) => res.data);
}

export function updateDebt(id, payload) {
  return apiClient.put(`/debts/${id}`, payload).then((res) => res.data);
}

/**
 * Settle (part of) a credit by giving the supplier products.
 * payload: { type: 'EXCHANGE_SAME' | 'EXCHANGE_DIFFERENT', branchId, paymentDate, lines: [{ debtItemId, productId, quantity, unitValue }],
 *            cashPaid, method, reference, note }
 */
export function settleDebtByExchange(id, payload) {
  return apiClient.post(`/debts/${id}/exchanges`, payload).then((res) => res.data);
}

/** The default value of giving some units of a product (their FIFO cost) and how many are in stock: { available, unitCost, ... } */
export function getExchangeQuote(id, { productId, branchId, quantity }) {
  return apiClient.get(`/debts/${id}/exchange-quote`, { params: { productId, branchId, quantity } }).then((res) => res.data);
}

/** payload: { amount, paymentDate, method, reference, note } */
export function recordDebtPayment(id, payload) {
  return apiClient.post(`/debts/${id}/payments`, payload).then((res) => res.data);
}
