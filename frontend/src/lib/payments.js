import { auth } from '../firebase/firebase'

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/+$/, '')

async function paymentRequest(path, { method = 'GET', body } = {}) {
  const user = auth.currentUser
  const token = user ? await user.getIdToken() : null
  const response = await fetch(`${apiBaseUrl}/api/payments${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.message || `Payment service returned ${response.status}.`)
  return result
}

export async function fetchPaymentConfig() {
  return paymentRequest('/config')
}

export async function fetchPaymentAccess() {
  return paymentRequest('/me')
}

export async function createPaymentRequest(packageId, transactionReference) {
  return paymentRequest('/requests', {
    method: 'POST',
    body: { packageId, transactionReference },
  })
}

export async function fetchPendingPayments() {
  return paymentRequest('/admin/requests')
}

export async function fetchAdminReport(packageId = 'all') {
  return paymentRequest(`/admin/report?packageId=${encodeURIComponent(packageId)}`)
}

export async function fetchFeedMemberships(userIds) {
  const uniqueIds = [...new Set(userIds)]
  const batches = []
  for (let index = 0; index < uniqueIds.length; index += 30) {
    batches.push(uniqueIds.slice(index, index + 30))
  }
  const results = await Promise.all(batches.map((batch) => paymentRequest(
    `/feed-memberships?uids=${encodeURIComponent(batch.join(','))}`,
  )))
  return results.flatMap((result) => result.memberships)
}

export async function approvePayment(requestId) {
  return paymentRequest(`/admin/requests/${encodeURIComponent(requestId)}/approve`, {
    method: 'POST',
    body: {},
  })
}

export async function verifyPayment(requestId, transactionReference, confirmedAmount) {
  return paymentRequest(`/admin/requests/${encodeURIComponent(requestId)}/verify`, {
    method: 'POST',
    body: { transactionReference, confirmedAmount },
  })
}

export async function rejectPayment(requestId, reason) {
  return paymentRequest(`/admin/requests/${encodeURIComponent(requestId)}/reject`, {
    method: 'POST',
    body: { reason },
  })
}

export async function resolveRefund(requestId, resolution, reason) {
  return paymentRequest(`/admin/requests/${encodeURIComponent(requestId)}/refund-resolution`, {
    method: 'POST',
    body: { resolution, reason },
  })
}
