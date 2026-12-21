import { auth } from '../firebase/firebase'

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/+$/, '')

async function superadminRequest(path, { method = 'GET', body } = {}) {
  const user = auth.currentUser
  if (!user) throw new Error('Sign in with the Superadmin account first.')
  const response = await fetch(`${apiBaseUrl}/api/superadmin${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${await user.getIdToken()}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.message || `Superadmin service returned ${response.status}.`)
  return result
}

export async function fetchSuperadminSession() {
  return superadminRequest('/me')
}

export async function fetchSuperadminOverview() {
  return superadminRequest('/overview')
}

export async function fetchSuperadminAccounts(search = '', status = 'all') {
  const query = new URLSearchParams({ search, status })
  return superadminRequest(`/accounts?${query}`)
}

export async function fetchSuperadminAccount(uid) {
  return superadminRequest(`/accounts/${encodeURIComponent(uid)}`)
}

export async function decideSuperadminAccount(uid, action, reason) {
  return superadminRequest(`/accounts/${encodeURIComponent(uid)}/action`, {
    method: 'POST',
    body: { action, reason },
  })
}

export async function fetchModerationReports() {
  return superadminRequest('/reports')
}

export async function decideModerationReport(reportId, action, reason) {
  return superadminRequest(`/reports/${encodeURIComponent(reportId)}/action`, {
    method: 'POST',
    body: { action, reason },
  })
}

export async function fetchSuperadminAudit() {
  return superadminRequest('/audit')
}
