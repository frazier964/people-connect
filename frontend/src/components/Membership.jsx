import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, Clock3, LoaderCircle, ShieldCheck } from 'lucide-react'
import {
  approvePayment, createPaymentRequest, fetchAdminReport, fetchPaymentConfig,
  fetchPendingPayments, rejectPayment, resolveRefund, verifyPayment,
} from '../lib/payments'
import './Membership.css'

function formatDate(value) {
  const date = value?.toDate?.() || (value ? new Date(value) : null)
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString() : 'Not available'
}

function MembershipPage({ access, accessError, onRefresh, notify }) {
  const [config, setConfig] = useState(null)
  const [configError, setConfigError] = useState('')
  const [packageId, setPackageId] = useState(access?.subscription?.packageId || 'basic')
  const [transactionReference, setTransactionReference] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    fetchPaymentConfig().then((result) => {
      if (active) setConfig(result)
    }).catch((error) => {
      if (active) setConfigError(error.message)
    })
    return () => { active = false }
  }, [])

  async function submitPaymentRequest(event) {
    event.preventDefault()
    setBusy(true)
    try {
      await createPaymentRequest(packageId, transactionReference)
      setTransactionReference('')
      notify('Payment request sent to the superadmin for verification.')
      await onRefresh()
    } catch (error) {
      notify(error.message || 'Unable to send the payment request.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const activeSubscription = access?.subscription?.status === 'active' ? access.subscription : null
  const selectedPackage = config?.packages.find((item) => item.id === packageId)
  return (
    <main className="membership-page">
      <header className="membership-heading">
        <span className="membership-icon"><ShieldCheck size={23} /></span>
        <p className="eyebrow">PEOPLE CONNECT MEMBERSHIP</p>
        <h1>{activeSubscription ? 'Your membership' : 'Choose your membership'}</h1>
        <p>{activeSubscription
          ? `Your ${activeSubscription.packageName} membership is active. Renew manually whenever you are ready.`
          : 'Choose a weekly or monthly package, pay manually, and submit the reference for independent review.'}</p>
      </header>

      {accessError && <p className="membership-alert" role="alert"><AlertCircle size={17} /> {accessError}</p>}
      {configError && <p className="membership-alert" role="alert"><AlertCircle size={17} /> {configError}</p>}
      {!config && !configError && <div className="membership-loading"><LoaderCircle className="spin" size={20} /> Loading secure payment details…</div>}

      {config && (
        <>
          <section aria-label="Membership packages" className="membership-packages">
            {config.packages.map((item) => (
              <button
                aria-pressed={packageId === item.id}
                className={`membership-package${packageId === item.id ? ' selected' : ''}${item.featured ? ' featured' : ''}`}
                key={item.id}
                onClick={() => setPackageId(item.id)}
                type="button"
              >
                <span>{item.name}</span>
                <strong>KES {item.amount.toLocaleString()}</strong>
                <small>{item.durationDays} days of access</small>
                <ul>{item.benefits.map((benefit) => <li key={benefit}>{benefit}</li>)}</ul>
                {item.featured && <b className="membership-featured-label">MONTHLY · 30 DAYS</b>}
                <span className="membership-select-label">{packageId === item.id ? 'Selected package' : 'Select package'}</span>
              </button>
            ))}
          </section>

          <section className="membership-payment-card">
            <h2>Pay by M-Pesa</h2>
            <p>Send <strong>KES {selectedPackage?.amount.toLocaleString()} for {selectedPackage?.name} ({selectedPackage?.durationDays} days)</strong> to this official payment number:</p>
            <strong className="membership-number">{config.destination}</strong>
            <p className="membership-note">This number is set by People Connect on the server and cannot be changed here. Do not send a payment screenshot.</p>
          </section>

          {access?.subscription && (
            <section className="membership-payment-card">
              <h2>Membership {activeSubscription ? 'active' : 'expired'}</h2>
              <p>{access.subscription.packageName} · KES {access.subscription.amount.toLocaleString()} · {access.subscription.durationDays} days</p>
              <p>Started: <strong>{formatDate(access.subscription.startedAt)}</strong></p>
              <p>Expires: <strong>{formatDate(access.subscription.expiresAt)}</strong> · {access.subscription.daysRemaining} days remaining</p>
              <p>Verified transaction: <strong>{access.subscription.transactionReference}</strong></p>
            </section>
          )}

          <form className="membership-form" onSubmit={submitPaymentRequest}>
            <h2>{activeSubscription ? 'Renew or change package' : 'Submit payment for review'}</h2>
            <label htmlFor="membership-reference">M-Pesa transaction reference</label>
            <input
              autoComplete="off"
              id="membership-reference"
              maxLength={20}
              onChange={(event) => setTransactionReference(event.target.value.toUpperCase())}
              pattern="[A-Za-z0-9]{6,20}"
              required
              value={transactionReference}
            />
            <p>Submitting a reference does not activate or renew membership. The superadmin must match the payment in the official M-Pesa account. Renewals are always manual.</p>
            <button className="button button-primary" disabled={busy || Boolean(accessError) || !access || !selectedPackage} type="submit">
              {busy ? <LoaderCircle className="spin" size={16} /> : null}
              {activeSubscription ? `Submit KES ${selectedPackage?.amount.toLocaleString()} renewal` : 'Submit payment for review'}
            </button>
          </form>

          <section aria-label="Payment request history" className="membership-history">
            <div className="membership-history-title"><h2>Payment requests</h2><button className="button button-outline" onClick={onRefresh} type="button">Refresh status</button></div>
            {access?.requests?.length ? access.requests.map((request) => (
              <article className="membership-request" key={request.id}>
                <span className={`membership-status status-${request.status}`}>
                  {request.status === 'approved' ? <CheckCircle2 size={14} /> : <Clock3 size={14} />}
                  {request.status}
                </span>
                <span>{request.packageName} · KES {request.amount.toLocaleString()}</span>
                <span>{request.submittedTransactionReference}</span>
                <time>{formatDate(request.createdAt)}</time>
              </article>
            )) : <p className="membership-empty">No payment requests yet.</p>}
          </section>
        </>
      )}
    </main>
  )
}

export function AdminPaymentsPage({ notify }) {
  const [requests, setRequests] = useState([])
  const [report, setReport] = useState(null)
  const [packageFilter, setPackageFilter] = useState('all')
  const [references, setReferences] = useState({})
  const [confirmations, setConfirmations] = useState({})
  const [reasons, setReasons] = useState({})
  const [refundResolutions, setRefundResolutions] = useState({})
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    setError('')
    try {
      const [pendingResult, reportResult] = await Promise.all([
        fetchPendingPayments(),
        fetchAdminReport(packageFilter),
      ])
      setRequests(pendingResult.requests)
      setReport(reportResult)
    } catch (requestError) {
      setError(requestError.message)
    }
  }, [packageFilter])

  useEffect(() => {
    let active = true
    Promise.all([fetchPendingPayments(), fetchAdminReport(packageFilter)]).then(([pendingResult, reportResult]) => {
      if (!active) return
      setRequests(pendingResult.requests)
      setReport(reportResult)
      setError('')
    }).catch((requestError) => {
      if (active) setError(requestError.message)
    })
    return () => { active = false }
  }, [packageFilter])

  async function verify(request) {
    if (!confirmations[request.id]) return
    setBusyId(request.id)
    try {
      await verifyPayment(request.id, references[request.id] || request.submittedTransactionReference, request.amount)
      notify(`Verified ${request.packageName} payment. Membership still requires a separate approval.`)
      await refresh()
    } catch (requestError) {
      notify(requestError.message || 'Unable to verify payment.', 'error')
    } finally {
      setBusyId('')
    }
  }

  async function approve(request) {
    setBusyId(request.id)
    try {
      await approvePayment(request.id)
      notify(`Approved ${request.packageName} membership.`)
      await refresh()
    } catch (requestError) {
      notify(requestError.message || 'Unable to approve membership.', 'error')
    } finally {
      setBusyId('')
    }
  }

  async function reject(request) {
    const reason = reasons[request.id]?.trim()
    if (!reason) return
    setBusyId(request.id)
    try {
      await rejectPayment(request.id, reason)
      notify(request.paymentStatus === 'verified'
        ? 'Membership rejected; payment resolution is pending.'
        : 'Membership request rejected.')
      await refresh()
    } catch (requestError) {
      notify(requestError.message || 'Unable to reject payment.', 'error')
    } finally {
      setBusyId('')
    }
  }

  async function resolvePayment(request) {
    const reason = reasons[request.id]?.trim()
    const resolution = refundResolutions[request.id]
    if (!reason || !resolution) return
    setBusyId(request.id)
    try {
      await resolveRefund(request.id, resolution, reason)
      notify('Payment resolution recorded.')
      await refresh()
    } catch (requestError) {
      notify(requestError.message || 'Unable to resolve payment.', 'error')
    } finally {
      setBusyId('')
    }
  }

  return (
    <main className="membership-page admin-payments">
      <header className="membership-heading">
        <span className="membership-icon"><ShieldCheck size={23} /></span>
        <p className="eyebrow">SUPERADMIN</p>
        <h1>Review M-Pesa payments</h1>
        <p>Verify each transfer in the official M-Pesa account before approving. Never approve from a user-submitted reference or screenshot alone.</p>
      </header>
      {error && <p className="membership-alert" role="alert"><AlertCircle size={17} /> {error}</p>}
      <div className="membership-history-title"><h2>Pending requests ({requests.length})</h2><button className="button button-outline" onClick={refresh} type="button">Refresh</button></div>
      {!requests.length && !error && <p className="membership-empty">There are no pending payment requests.</p>}
      <section className="admin-payment-list">
        {requests.map((request) => (
          <article className="admin-payment-card" key={request.id}>
            <div className="admin-payment-summary">
              <h2>{request.packageName} · KES {request.amount.toLocaleString()}</h2>
              <p>{request.userEmail || request.userId}</p>
              <p>Submitted reference: <strong>{request.submittedTransactionReference}</strong></p>
              <time>{formatDate(request.createdAt)}</time>
            </div>
            <p>Request status: <strong>{request.status}</strong> · Payment: <strong>{request.paymentStatus}</strong></p>
            {request.status === 'payment_verification_pending' && <>
              <label>
                Reference confirmed in M-Pesa
                <input
                  autoComplete="off"
                  maxLength={20}
                  onChange={(event) => setReferences((current) => ({ ...current, [request.id]: event.target.value.toUpperCase() }))}
                  pattern="[A-Za-z0-9]{6,20}"
                  value={references[request.id] ?? request.submittedTransactionReference}
                />
              </label>
              <label className="admin-confirmation">
                <input
                  checked={confirmations[request.id] === true}
                  onChange={(event) => setConfirmations((current) => ({ ...current, [request.id]: event.target.checked }))}
                  type="checkbox"
                />
                I independently matched this reference and amount in the official M-Pesa account.
              </label>
            </>}
            {request.status !== 'refund_pending' && <label>
              Decision reason
              <textarea
                maxLength={500}
                onChange={(event) => setReasons((current) => ({ ...current, [request.id]: event.target.value }))}
                value={reasons[request.id] || ''}
              />
            </label>}
            {request.status === 'refund_pending' && <>
              <p>Membership rejected. Refund or payment resolution is required.</p>
              <label>
                Resolution
                <select
                  onChange={(event) => setRefundResolutions((current) => ({ ...current, [request.id]: event.target.value }))}
                  value={refundResolutions[request.id] || ''}
                >
                  <option value="">Select resolution</option>
                  <option value="refunded">Refund completed</option>
                  <option value="resolved_without_refund">Resolved without refund</option>
                </select>
              </label>
              <label>
                Resolution reason
                <textarea
                  maxLength={500}
                  onChange={(event) => setReasons((current) => ({ ...current, [request.id]: event.target.value }))}
                  value={reasons[request.id] || ''}
                />
              </label>
            </>}
            <div className="admin-payment-actions">
              {request.status === 'payment_verification_pending' && <button className="button button-primary" disabled={busyId === request.id || !confirmations[request.id]} onClick={() => verify(request)} type="button">Verify payment</button>}
              {request.status === 'awaiting_superadmin_approval' && <button className="button button-primary" disabled={busyId === request.id} onClick={() => approve(request)} type="button">Approve membership</button>}
              {request.status !== 'refund_pending' && <button className="button button-outline" disabled={busyId === request.id || !reasons[request.id]?.trim()} onClick={() => reject(request)} type="button">Reject request</button>}
              {request.status === 'refund_pending' && <button className="button button-primary" disabled={busyId === request.id || !refundResolutions[request.id] || !reasons[request.id]?.trim()} onClick={() => resolvePayment(request)} type="button">Record resolution</button>}
            </div>
          </article>
        ))}
      </section>
      <section className="membership-history admin-subscriptions">
        <div className="membership-history-title">
          <h2>Subscriptions and reports</h2>
          <label className="admin-package-filter">
            Package
            <select onChange={(event) => setPackageFilter(event.target.value)} value={packageFilter}>
              <option value="all">All packages</option>
              <option value="basic">Basic</option>
              <option value="premium">Premium</option>
              <option value="vip-weekly">VIP Weekly</option>
              <option value="vip-monthly">VIP Monthly</option>
            </select>
          </label>
        </div>
        {report && <p className="admin-revenue">Approved revenue this month: <strong>KES {report.monthlyRevenue.toLocaleString()}</strong></p>}
        {!report?.subscriptions?.length && <p className="membership-empty">No subscriptions in this package filter.</p>}
        {report?.subscriptions?.map((subscription) => (
          <article className="admin-subscriber" key={subscription.id}>
            <div>
              <strong>{subscription.fullName || subscription.userEmail || subscription.userId}</strong>
              <span>{subscription.userEmail}</span>
            </div>
            <span>{subscription.packageName}</span>
            <span>KES {subscription.amount.toLocaleString()} · {subscription.durationDays} days</span>
            <span className={`membership-status status-${subscription.status}`}>{subscription.status}</span>
            <span>Expires {formatDate(subscription.expiresAt)}</span>
          </article>
        ))}
        <div className="membership-history-title"><h2>Payment history</h2></div>
        {report?.payments?.map((payment) => (
          <article className="membership-request" key={payment.id}>
            <span className={`membership-status status-${payment.status}`}>{payment.status}</span>
            <span>{payment.packageName} · KES {payment.amount.toLocaleString()}</span>
            <span>{payment.verifiedTransactionReference || payment.submittedTransactionReference}</span>
            <time>{formatDate(payment.reviewedAt || payment.createdAt)}</time>
          </article>
        ))}
      </section>
    </main>
  )
}

export default MembershipPage
