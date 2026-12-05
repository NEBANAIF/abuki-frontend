import apiClient from './client.js';

export function searchLoans({ scope = 'ALL', branchId, customerId, status, outstandingOnly, dueFrom, dueTo, search, page = 0, size = 20 } = {}) {
  return apiClient
    .get('/loans', { params: { scope, branchId, customerId, status, outstandingOnly, dueFrom, dueTo, search, page, size } })
    .then((res) => res.data);
}

export function getLoan(id) {
  return apiClient.get(`/loans/${id}`).then((res) => res.data);
}

/** payload: { method, amount, bankName, accountReference } - mirrors RecordLoanPaymentRequest. */
export function recordLoanPayment(loanId, payload) {
  return apiClient.post(`/loans/${loanId}/payments`, payload).then((res) => res.data);
}

/**
 * Settle a loan by getting some of the original products back.
 * payload: { items: [{ saleBatchAllocationId, quantity }], paymentMethod, bankId, accountReference, note }
 * (paymentMethod / bankId only matter if the goods are worth more than is still owed - the difference is paid back.)
 */
export function settleLoanByReturn(loanId, payload) {
  return apiClient.post(`/loans/${loanId}/returns`, payload).then((res) => res.data);
}

/**
 * Settle a loan by receiving other products instead.
 * payload: { lines: [{ productId, quantity, unitValue }], cashReceived, method, bankId, accountReference, note }
 */
export function settleLoanByExchange(loanId, payload) {
  return apiClient.post(`/loans/${loanId}/exchanges`, payload).then((res) => res.data);
}

/** The default value of receiving a product (what it last cost here) and how many are in stock: { available, unitCost, ... } */
export function getLoanExchangeQuote(loanId, productId) {
  return apiClient.get(`/loans/${loanId}/exchange-quote`, { params: { productId } }).then((res) => res.data);
}
