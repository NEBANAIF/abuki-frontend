import apiClient from './client.js';

/**
 * SalesHistoryController.search takes `from`/`to` as full ISO instants
 * (DATE_TIME, not DATE) - date-only inputs from a <input type="date"> are
 * expanded here to start-of-day / end-of-day so callers can keep passing
 * plain 'YYYY-MM-DD' strings.
 */
export function searchSales({ scope = 'ALL', branchId, customerId, productId, paymentStatus, status, from, to, fromAt, toAt, search, page = 0, size = 20 } = {}) {
  return apiClient
    .get('/sales', {
      params: {
        scope,
        branchId,
        customerId,
        productId,
        paymentStatus,
        status,
        // fromAt / toAt are exact instants (the page's own local days); from / to are plain dates read as UTC.
        from: fromAt || (from ? `${from}T00:00:00Z` : undefined),
        to: toAt || (to ? `${to}T23:59:59.999Z` : undefined),
        search,
        page,
        size,
        sort: 'createdAt,desc',
      },
    })
    .then((res) => res.data);
}

export function getSale(id) {
  return apiClient.get(`/sales/${id}`).then((res) => res.data);
}

export function voidSale(id, reason) {
  return apiClient.post(`/sales/${id}/void`, { reason }).then((res) => res.data);
}

/** GET /api/sales/import/template - the .xlsx a person fills in and re-uploads via importSales(). Returns a Blob. */
export function downloadSalesImportTemplate() {
  return apiClient.get('/sales/import/template', { responseType: 'blob' }).then((res) => res.data);
}

/**
 * POST /api/sales/import - records sales that already happened (POS_ACCESS required).
 * Returns { totalLines, totalSales, imported, failed, skippedEmptyRows, results: [{ rowNumber, invoiceNo, lines,
 * success, message }] } - always 200 even when every sale was refused; read the summary, not the status.
 * `branchId` is used for rows whose Branch cell is blank; `bankId` for rows paid by Bank.
 */
export function importSales(file, { branchId, bankId } = {}) {
  const formData = new FormData();
  formData.append('file', file);
  if (branchId) formData.append('branchId', branchId);
  if (bankId) formData.append('bankId', bankId);
  return apiClient
    .post('/sales/import', formData, { headers: { 'Content-Type': 'multipart/form-data' } })
    .then((res) => res.data);
}

/** An admin accepts the past date of a sale entered by someone without approval rights. */
export function approveSaleDate(id) {
  return apiClient.post(`/sales/${id}/approve-date`).then((res) => res.data);
}

/** ...or refuses it: the sale is voided with this reason. */
export function rejectSaleDate(id, reason) {
  return apiClient.post(`/sales/${id}/reject-date`, { reason }).then((res) => res.data);
}

/** Moves a sale (and its payments, loan, stock movements and ledger entries) to another day. date is 'YYYY-MM-DD'. */
export function changeSaleDate(id, date) {
  return apiClient.patch(`/sales/${id}/date`, { date }).then((res) => res.data);
}
