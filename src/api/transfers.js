import apiClient from './client.js';

export function searchTransfers({ scope = 'ALL', branchId, status, search, productId, from, to, fromAt, toAt, page = 0, size = 20 } = {}) {
  return apiClient
    .get('/transfers', { params: {
        scope, branchId, status, search, productId, page, size, sort: 'createdAt,desc',
        // fromAt / toAt are exact instants (the page's own local days); from / to are plain dates read as UTC.
        from: fromAt || (from ? `${from}T00:00:00Z` : undefined),
        to: toAt || (to ? `${to}T23:59:59.999Z` : undefined),
      },
    })
    .then((res) => res.data);
}

export function getTransfer(id) {
  return apiClient.get(`/transfers/${id}`).then((res) => res.data);
}

/** { sourceBranchId, destinationBranchId, items: [{productId, quantity}] } */
export function createTransfer(transfer) {
  return apiClient.post('/transfers', transfer).then((res) => res.data);
}

/** Branch A refuses a request (only while REQUESTED). */
export function rejectTransfer(id, reason) {
  return apiClient.post(`/transfers/${id}/reject`, { reason }).then((res) => res.data);
}

/** Branch B withdraws its request (only while REQUESTED). */
export function cancelTransfer(id) {
  return apiClient.post(`/transfers/${id}/cancel`).then((res) => res.data);
}

/**
 * 2. Branch A (TRANSFER_SHIP) records what it ships: that quantity leaves its stock.
 * payload: { items: [{ itemId, shippedQuantity }], note }
 */
export function shipTransfer(id, payload) {
  return apiClient.post(`/transfers/${id}/ship`, payload).then((res) => res.data);
}

/**
 * 3. Branch B (TRANSFER_RECEIVE) records what actually arrived: that quantity is added to its stock; the difference is kept.
 * payload: { items: [{ itemId, receivedQuantity }], note }
 */
export function receiveTransfer(id, payload) {
  return apiClient.post(`/transfers/${id}/receive`, payload).then((res) => res.data);
}

/** 4. Branch A (TRANSFER_CONFIRM) confirms what was received and the discrepancy. */
export function confirmTransfer(id, note) {
  return apiClient.post(`/transfers/${id}/confirm`, { note }).then((res) => res.data);
}

/** 5. An admin (TRANSFER_ADMIN_APPROVE) approves: the transfer is completed and locked. */
export function completeTransfer(id, note) {
  return apiClient.post(`/transfers/${id}/complete`, { note }).then((res) => res.data);
}

/** The short report: requested / shipped / received / discrepancy, branches and final status. */
export function getTransferReport(id) {
  return apiClient.get(`/transfers/${id}/report`).then((res) => res.data);
}
