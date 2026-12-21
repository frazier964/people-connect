import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, LoaderCircle, LogOut, RefreshCw, ShieldCheck, XCircle } from 'lucide-react'
import { AdminPaymentsPage } from './Membership'
import { deleteModeratedMedia } from '../lib/media'
import {
  decideModerationReport, decideSuperadminAccount, fetchModerationReports, fetchSuperadminAccount,
  fetchSuperadminAccounts, fetchSuperadminAudit, fetchSuperadminOverview,
} from '../lib/superadmin'
import './Superadmin.css'

const TABS = [
  ['overview', 'Overview'],
  ['accounts', 'Accounts'],
  ['memberships', 'Memberships & payments'],
  ['moderation', 'Content moderation'],
  ['audit', 'Audit log'],
]

const OVERVIEW_LABELS = {
  totalUsers: 'Registered users',
  pendingAccounts: 'Pending account approvals',
  approvedAccounts: 'Approved accounts',
  rejectedAccounts: 'Rejected accounts',
  suspendedAccounts: 'Suspended accounts',
  activeMemberships: 'Active memberships',
  expiredMemberships: 'Expired memberships',
  paymentVerificationPending: 'Payments to verify',
  pendingMembershipRequests: 'Membership approvals',
  verifiedPayments: 'Verified payments',
  unverifiedPayments: 'Unverified payments',
  reportedPosts: 'Open post reports',
  monthlyRevenue: 'Approved revenue this month (KES)',
}

function formatDate(value) {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString() : 'Not available'
}

export default function SuperadminDashboard({ notify, onLogout }) {
  const [tab, setTab] = useState('overview')
  const [overview, setOverview] = useState(null)
  const [accounts, setAccounts] = useState([])
  const [reports, setReports] = useState([])
  const [audit, setAudit] = useState([])
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('pending')
  const [reasons, setReasons] = useState({})
  const [selectedAccount, setSelectedAccount] = useState(null)
  const [accountDetails, setAccountDetails] = useState(null)
  const [accountLoading, setAccountLoading] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const refreshOverview = useCallback(async () => {
    try {
      const result = await fetchSuperadminOverview()
      setOverview(result.overview)
    } catch (requestError) {
      setError(requestError.message)
    }
  }, [])

  const refreshAccounts = useCallback(async () => {
    try {
      const result = await fetchSuperadminAccounts(search, statusFilter)
      setAccounts(result.accounts)
    } catch (requestError) {
      setError(requestError.message)
    }
  }, [search, statusFilter])

  const refreshReports = useCallback(async () => {
    try {
      const result = await fetchModerationReports()
      setReports(result.reports)
    } catch (requestError) {
      setError(requestError.message)
    }
  }, [])

  const refreshAudit = useCallback(async () => {
    try {
      const result = await fetchSuperadminAudit()
      setAudit(result.entries)
    } catch (requestError) {
      setError(requestError.message)
    }
  }, [])

  const refresh = useCallback(async () => {
    await Promise.all([refreshOverview(), refreshAccounts(), refreshReports(), refreshAudit()])
    setLoading(false)
  }, [refreshAccounts, refreshAudit, refreshOverview, refreshReports])

  useEffect(() => { refresh() }, [refresh])

  async function reload() {
    setLoading(true)
    setError('')
    await refresh()
  }

  async function viewAccount(account) {
    setSelectedAccount(account)
    setAccountDetails(null)
    setAccountLoading(true)
    try {
      const result = await fetchSuperadminAccount(account.uid)
      setAccountDetails(result.account)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setAccountLoading(false)
    }
  }

  async function accountAction(account, action) {
    const reason = reasons[account.uid]?.trim()
    if (!reason) return
    try {
      await decideSuperadminAccount(account.uid, action, reason)
      notify(`Account ${action} completed.`)
      await reload()
    } catch (requestError) {
      notify(requestError.message || 'Unable to update account status.', 'error')
    }
  }

  async function moderationAction(report, action) {
    const reason = reasons[report.id]?.trim()
    if (!reason) return
    try {
      if (action === 'remove' && report.post?.attachments?.length) {
        await deleteModeratedMedia(
          report.post.authorId,
          report.post.attachments.map((attachment) => attachment.path).filter(Boolean),
        )
      }
      await decideModerationReport(report.id, action, reason)
      notify(action === 'remove' ? 'Reported post and its media were removed.' : 'Report dismissed.')
      await reload()
    } catch (requestError) {
      notify(requestError.message || 'Unable to complete moderation action.', 'error')
    }
  }

  return (
    <main className="superadmin-dashboard">
      <header className="superadmin-heading">
        <div><ShieldCheck size={24} /><p className="eyebrow">PEOPLE CONNECT · SUPERADMIN</p><h1>Platform control center</h1></div>
        <div className="superadmin-heading-actions">
          <button className="button button-outline" disabled={loading} onClick={reload} type="button"><RefreshCw size={15} /> Refresh</button>
          <button className="button button-outline" onClick={onLogout} type="button"><LogOut size={15} /> Sign out</button>
        </div>
      </header>
      <nav aria-label="Superadmin sections" className="superadmin-tabs">
        {TABS.map(([id, label]) => <button aria-pressed={tab === id} className={tab === id ? 'active' : ''} key={id} onClick={() => setTab(id)} type="button">{label}</button>)}
      </nav>
      {error && <p className="superadmin-error" role="alert">{error}</p>}
      {loading && !overview && <p className="superadmin-loading"><LoaderCircle className="spin" size={18} /> Loading administration data…</p>}

      {tab === 'overview' && overview && <section aria-label="Platform overview" className="superadmin-overview">
        {Object.entries(OVERVIEW_LABELS).map(([key, label]) => (
          <article className="superadmin-metric" key={key}><span>{label}</span><strong>{Number(overview[key] || 0).toLocaleString()}</strong></article>
        ))}
      </section>}

      {tab === 'accounts' && <section className="superadmin-panel">
        <div className="superadmin-panel-heading"><h2>User management</h2><span>{accounts.length} accounts shown</span></div>
        <form className="superadmin-search" onSubmit={(event) => { event.preventDefault(); refreshAccounts() }}>
          <input aria-label="Search users by email or username" onChange={(event) => setSearch(event.target.value)} placeholder="Search email or username" value={search} />
          <select aria-label="Filter by account status" onChange={(event) => setStatusFilter(event.target.value)} value={statusFilter}>
            {['pending', 'approved', 'rejected', 'suspended', 'all'].map((status) => <option key={status} value={status}>{status}</option>)}
          </select>
          <button className="button button-outline" type="submit">Search</button>
        </form>
        {!accounts.length && <p className="superadmin-empty">No accounts match this filter.</p>}
        {accounts.map((account) => (
          <article className="superadmin-account-row" key={account.uid}>
            <div className="superadmin-account-heading">
              <strong>{account.fullName || account.email || account.uid}</strong>
              <span>{account.email} · @{account.username} · {account.accountStatus}</span>
              {account.accountDecisionReason && <small>Last decision: {account.accountDecisionReason}</small>}
            </div>
            <label>Decision reason<input maxLength={500} onChange={(event) => setReasons((current) => ({ ...current, [account.uid]: event.target.value }))} value={reasons[account.uid] || ''} /></label>
            <div className="superadmin-row-actions">
              <button className="button button-outline" onClick={() => viewAccount(account)} type="button">View profile</button>
              {account.accountStatus === 'pending' && <>
                <button className="button button-primary" disabled={!reasons[account.uid]?.trim()} onClick={() => accountAction(account, 'approve')} type="button"><CheckCircle2 size={15} /> Approve</button>
                <button className="button button-outline" disabled={!reasons[account.uid]?.trim()} onClick={() => accountAction(account, 'reject')} type="button"><XCircle size={15} /> Reject</button>
              </>}
              {account.accountStatus === 'approved' && <button className="button button-outline" disabled={!reasons[account.uid]?.trim()} onClick={() => accountAction(account, 'suspend')} type="button">Suspend</button>}
              {account.accountStatus === 'suspended' && <button className="button button-primary" disabled={!reasons[account.uid]?.trim()} onClick={() => accountAction(account, 'reactivate')} type="button">Reactivate</button>}
            </div>
          </article>
        ))}
        {selectedAccount && <article className="superadmin-panel">
          <div className="superadmin-panel-heading">
            <h2>Account details: {selectedAccount.fullName || selectedAccount.email || selectedAccount.uid}</h2>
            <button className="button button-outline" onClick={() => { setSelectedAccount(null); setAccountDetails(null) }} type="button">Close</button>
          </div>
          {accountLoading && <p className="superadmin-loading"><LoaderCircle className="spin" size={18} /> Loading account details…</p>}
          {accountDetails && <>
            <p>{accountDetails.email} · {accountDetails.emailVerified ? 'Email verified' : 'Email not verified'} · {accountDetails.disabled ? 'Disabled' : 'Enabled'}</p>
            <p>Account status: <strong>{accountDetails.accountStatus}</strong>{accountDetails.profile.accountDecisionReason ? ` · ${accountDetails.profile.accountDecisionReason}` : ''}</p>
            <p>Profile: @{accountDetails.profile.username || '—'} · {accountDetails.profile.location || 'No location'} · {accountDetails.profile.profession || 'No profession'}</p>
            <p>{accountDetails.profile.bio || 'No bio provided.'}</p>
            <h3>Membership</h3>
            {accountDetails.subscription
              ? <p>{accountDetails.subscription.packageName} · {accountDetails.subscription.status} · Expires {formatDate(accountDetails.subscription.expiresAt)}</p>
              : <p>No membership record.</p>}
            <h3>Payment history</h3>
            {accountDetails.payments.length
              ? accountDetails.payments.map((payment) => (
                <p key={payment.id}>{payment.packageName} · KES {Number(payment.amount || 0).toLocaleString()} · {payment.status} · {payment.verifiedTransactionReference || payment.submittedTransactionReference || 'No reference'}</p>
              ))
              : <p>No payment records.</p>}
          </>}
        </article>}
      </section>}

      {tab === 'memberships' && <AdminPaymentsPage notify={notify} />}

      {tab === 'moderation' && <section className="superadmin-panel">
        <div className="superadmin-panel-heading"><h2>Reported posts</h2><span>{reports.length} open reports</span></div>
        {!reports.length && <p className="superadmin-empty">No open post reports.</p>}
        {reports.map((report) => (
          <article className="superadmin-report" key={report.id}>
            <strong>Report: {report.reason}</strong>
            <span>Post: {report.post?.content || 'The reported post is unavailable.'}</span>
            <small>Post ID: {report.postId} · Reporter: {report.reporterId} · {formatDate(report.createdAt)}</small>
            <label>Moderation reason<input maxLength={500} onChange={(event) => setReasons((current) => ({ ...current, [report.id]: event.target.value }))} value={reasons[report.id] || ''} /></label>
            <div className="superadmin-row-actions">
              <button className="button button-primary" disabled={!reasons[report.id]?.trim()} onClick={() => moderationAction(report, 'remove')} type="button">Remove post</button>
              <button className="button button-outline" disabled={!reasons[report.id]?.trim()} onClick={() => moderationAction(report, 'dismiss')} type="button">Dismiss report</button>
            </div>
          </article>
        ))}
      </section>}

      {tab === 'audit' && <section className="superadmin-panel">
        <div className="superadmin-panel-heading"><h2>Administrative audit log</h2><span>Latest {audit.length} actions</span></div>
        {!audit.length && <p className="superadmin-empty">No recorded admin actions.</p>}
        {audit.map((entry) => (
          <article className="superadmin-audit-row" key={entry.id}>
            <strong>{entry.action}</strong><span>{entry.actorEmail} → {entry.affectedUid}</span>
            <small>{entry.reason} · {formatDate(entry.createdAt)}</small>
          </article>
        ))}
      </section>}
    </main>
  )
}
