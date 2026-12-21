import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { deleteApp, initializeApp } from 'firebase/app'
import {
  applyActionCode, connectAuthEmulator, createUserWithEmailAndPassword, inMemoryPersistence,
  initializeAuth, reload, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth'
import {
  addDoc, collection, collectionGroup, connectFirestoreEmulator, deleteDoc, doc, getCountFromServer, getDoc, getDocs,
  getFirestore, query, runTransaction, serverTimestamp, setDoc, updateDoc, where,
} from 'firebase/firestore'
import { connectStorageEmulator, getDownloadURL, getStorage, listAll, ref, uploadBytes } from 'firebase/storage'
import { publicProfileFrom } from './src/lib/profiles.js'

const projectId = 'demo-people-connect'
const require = createRequire(import.meta.url)
const app = initializeApp({
  apiKey: 'demo-api-key',
  authDomain: `${projectId}.firebaseapp.com`,
  projectId,
  storageBucket: `${projectId}.firebasestorage.app`,
  appId: 'demo-app-id',
})
const auth = initializeAuth(app, { persistence: inMemoryPersistence })
const db = getFirestore(app)
const storage = getStorage(app)
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
connectFirestoreEmulator(db, '127.0.0.1', 8080)
connectStorageEmulator(storage, '127.0.0.1', 9199)

async function expectDenied(operation, label, expectedCode = 'permission-denied') {
  await assert.rejects(operation, (error) => {
    assert.equal(error.code, expectedCode, `${label}: unexpected error ${error.code}`)
    return true
  }, `${label} should be rejected`)
}

async function verifyEmail(user) {
  await sendEmailVerification(user)
  const response = await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${projectId}/oobCodes`)
  assert.equal(response.ok, true, 'Auth emulator should expose verification email codes')
  const { oobCodes } = await response.json()
  const verificationCode = oobCodes.find((item) => item.email === user.email && item.requestType === 'VERIFY_EMAIL')?.oobCode
  assert.ok(verificationCode, 'verification email should be sent to the registered address')
  await applyActionCode(auth, verificationCode)
  await reload(user)
  await user.getIdToken(true)
  assert.equal(user.emailVerified, true)
}

async function setMembershipExpiry(uid, expiresAt) {
  const membershipFields = {
    status: { stringValue: 'active' },
    packageId: { stringValue: 'vip-monthly' },
    expiresAt: { timestampValue: expiresAt.toISOString() },
  }
  for (const collectionName of ['subscriptions', 'membershipAccess']) {
    const fields = collectionName === 'subscriptions'
      ? {
          ...membershipFields,
          userId: { stringValue: uid },
          packageName: { stringValue: 'VIP Monthly' },
          amount: { integerValue: '2000' },
          durationDays: { integerValue: '30' },
          currency: { stringValue: 'KES' },
          startedAt: { timestampValue: new Date(expiresAt.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString() },
        }
      : membershipFields
    const response = await fetch(
      `http://127.0.0.1:8080/v1/projects/${projectId}/databases/(default)/documents/${collectionName}/${uid}`,
      {
      method: 'PATCH',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
      },
    )
    assert.equal(response.ok, true, `${collectionName} fixture should be written: ${await response.text()}`)
  }
}

async function setAccountStatus(uid, status) {
  const response = await fetch(
    `http://127.0.0.1:8080/v1/projects/${projectId}/databases/(default)/documents/users/${uid}?updateMask.fieldPaths=accountStatus`,
    {
      method: 'PATCH',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { accountStatus: { stringValue: status } } }),
    },
  )
  assert.equal(response.ok, true, `account status fixture should be written: ${await response.text()}`)
}

async function expireMembership(uid, expiresAt) {
  for (const collectionName of ['subscriptions', 'membershipAccess']) {
    const response = await fetch(
      `http://127.0.0.1:8080/v1/projects/${projectId}/databases/(default)/documents/${collectionName}/${uid}?updateMask.fieldPaths=expiresAt`,
      {
        method: 'PATCH',
        headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { expiresAt: { timestampValue: expiresAt.toISOString() } } }),
      },
    )
    assert.equal(response.ok, true, `${collectionName} expiry should be updated: ${await response.text()}`)
  }
}

async function createInitialProfile(user, username) {
  const profile = {
    uid: user.uid,
    email: user.email,
    fullName: 'Emulator Member',
    role: 'user',
    accountStatus: 'pending',
    username,
    bio: '',
    phone: '5550100',
    location: '',
    profession: '',
    skills: [],
    availability: '',
    preferredDays: [],
    preferredTime: '',
    interests: [],
    avatarUrl: '',
    showBio: false,
    showPhone: false,
    showEmail: false,
    showLocation: false,
    showProfession: false,
    showSkills: false,
    showSchedule: false,
    showInterests: false,
    showAvatar: false,
    isPublic: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    termsAcceptedAt: serverTimestamp(),
  }
  await runTransaction(db, async (transaction) => {
    const claimRef = doc(db, 'usernames', username)
    assert.equal((await transaction.get(claimRef)).exists(), false)
    transaction.set(claimRef, { uid: user.uid, createdAt: serverTimestamp() })
    transaction.set(doc(db, 'users', user.uid), profile)
    transaction.set(doc(db, 'publicProfiles', user.uid), publicProfileFrom(profile))
  })
}

async function updateMemberProfile(user, updates) {
  await runTransaction(db, async (transaction) => {
    const userRef = doc(db, 'users', user.uid)
    const current = (await transaction.get(userRef)).data()
    const next = { ...current, ...updates, updatedAt: serverTimestamp() }
    transaction.set(userRef, next)
    transaction.set(doc(db, 'publicProfiles', user.uid), publicProfileFrom(next))
  })
}

async function paymentApiRequest(baseUrl, path, user, method = 'GET', body) {
  const token = user ? await user.getIdToken() : null
  const response = await fetch(`${baseUrl}/api/payments${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  return { status: response.status, data: await response.json() }
}

async function superadminApiRequest(baseUrl, path, user, method = 'GET', body) {
  const response = await fetch(`${baseUrl}/api/superadmin${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${await user.getIdToken()}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  return { status: response.status, data: await response.json() }
}

async function profileApiUpdate(baseUrl, user, updates) {
  const response = await fetch(`${baseUrl}/api/profiles/me`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${await user.getIdToken()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(updates),
  })
  return { status: response.status, data: await response.json() }
}

async function verifyThenApprovePayment(baseUrl, requestId, superadmin, reference, amount) {
  const verification = await paymentApiRequest(
    baseUrl,
    `/admin/requests/${requestId}/verify`,
    superadmin,
    'POST',
    { transactionReference: reference, confirmedAmount: amount },
  )
  assert.equal(verification.status, 200)
  return paymentApiRequest(baseUrl, `/admin/requests/${requestId}/approve`, superadmin, 'POST', {})
}

async function runPaymentApiSmoke(superadmin, member) {
  process.env.FIREBASE_PROJECT_ID = projectId
  process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
  process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099'
  process.env.MPESA_PAYMENT_NUMBER = '0114720935'
  process.env.SUPERADMIN_UID = superadmin.uid
  const { auth: adminAuth } = require('../backend/src/config/firebase')
  await adminAuth.setCustomUserClaims(superadmin.uid, { role: 'superadmin' })
  await superadmin.getIdToken(true)
  const api = require('../backend/src/server.js')
  const server = api.listen(0)

  try {
    const address = await new Promise((resolve, reject) => {
      server.once('listening', () => resolve(server.address()))
      server.once('error', reject)
    })
    const baseUrl = `http://127.0.0.1:${address.port}`
    const config = await paymentApiRequest(baseUrl, '/config', null)
    assert.equal(config.status, 200)
    assert.equal(config.data.destination, '0114720935')
    assert.deepEqual(config.data.packages.map(({ id, amount, durationDays }) => [id, amount, durationDays]), [
      ['basic', 300, 7],
      ['premium', 500, 7],
      ['vip-weekly', 1000, 7],
      ['vip-monthly', 2000, 30],
    ])

    assert.equal((await superadminApiRequest(baseUrl, '/me', superadmin)).status, 200)
    assert.equal((await superadminApiRequest(baseUrl, '/overview', member)).status, 403)
    const selfApprovalChange = await superadminApiRequest(
      baseUrl,
      `/accounts/${superadmin.uid}/action`,
      superadmin,
      'POST',
      { action: 'suspend', reason: 'Self-service role changes must be rejected.' },
    )
    assert.equal(selfApprovalChange.status, 400)
    assert.equal((await paymentApiRequest(baseUrl, '/me', member)).data.accountStatus, 'pending')
    const unapprovedPaymentRequest = await paymentApiRequest(baseUrl, '/requests', member, 'POST', {
      packageId: 'basic',
      transactionReference: 'PCPENDING01',
    })
    assert.equal(unapprovedPaymentRequest.status, 403, 'pending accounts cannot request membership')
    const accountApproval = await superadminApiRequest(baseUrl, `/accounts/${member.uid}/action`, superadmin, 'POST', {
      action: 'approve',
      reason: 'Identity reviewed and approved.',
    })
    assert.equal(accountApproval.status, 200)
    const accountDetails = await superadminApiRequest(baseUrl, `/accounts/${member.uid}`, superadmin)
    assert.equal(accountDetails.status, 200)
    assert.equal(accountDetails.data.account.accountStatus, 'approved')
    assert.equal(accountDetails.data.account.email, member.email)
    const noMembership = await paymentApiRequest(baseUrl, '/me', member)
    assert.equal(noMembership.status, 200)
    assert.equal(noMembership.data.subscription, null)
    assert.equal(noMembership.data.accountStatus, 'approved')
    const blockedProfileUpdate = await profileApiUpdate(baseUrl, member, { bio: 'Membership required' })
    assert.equal(blockedProfileUpdate.status, 403)
    const pending = await paymentApiRequest(baseUrl, '/requests', member, 'POST', {
      packageId: 'vip-monthly',
      transactionReference: 'PCVIP0001',
    })
    assert.equal(pending.status, 201)
    const pendingStatus = await paymentApiRequest(baseUrl, '/me', member)
    assert.equal(pendingStatus.data.subscription, null, 'a submitted transaction reference must not activate a membership')
    const adminQueue = await paymentApiRequest(baseUrl, '/admin/requests', superadmin)
    assert.ok(adminQueue.data.requests.some((request) => request.id === pending.data.request.id))
    const unauthorizedAdmin = await paymentApiRequest(baseUrl, '/admin/requests', member)
    assert.equal(unauthorizedAdmin.status, 403)

    const wrongAmount = await paymentApiRequest(
      baseUrl,
      `/admin/requests/${pending.data.request.id}/verify`,
      superadmin,
      'POST',
      { transactionReference: 'PCVIP0001', confirmedAmount: 1000 },
    )
    assert.equal(wrongAmount.status, 400)
    const monthlyVerification = await paymentApiRequest(
      baseUrl,
      `/admin/requests/${pending.data.request.id}/verify`,
      superadmin,
      'POST',
      { transactionReference: 'PCVIP0001', confirmedAmount: 2000 },
    )
    assert.equal(monthlyVerification.status, 200)
    assert.equal((await paymentApiRequest(baseUrl, '/me', member)).data.subscription, null,
      'verified payment must still await a separate membership approval')
    const monthlyApproval = await paymentApiRequest(
      baseUrl,
      `/admin/requests/${pending.data.request.id}/approve`,
      superadmin,
      'POST',
      {},
    )
    assert.equal(monthlyApproval.status, 200)
    const repeatedApproval = await paymentApiRequest(
      baseUrl,
      `/admin/requests/${pending.data.request.id}/approve`,
      superadmin,
      'POST',
      {},
    )
    assert.equal(repeatedApproval.status, 409, 'an approval must not be replayed')
    let activeMembership = (await paymentApiRequest(baseUrl, '/me', member)).data.subscription
    assert.equal(activeMembership.packageId, 'vip-monthly')
    assert.equal(
      Date.parse(activeMembership.expiresAt) - Date.parse(activeMembership.startedAt),
      30 * 24 * 60 * 60 * 1000,
    )
    assert.equal(activeMembership.status, 'active')
    assert.equal(activeMembership.daysRemaining, 30)
    const activeProfileUpdate = await profileApiUpdate(baseUrl, member, { bio: 'Active membership update' })
    assert.equal(activeProfileUpdate.status, 200)

    await updateMemberProfile(member, { bio: 'Verified VIP Monthly profile' })
    const publicProfile = (await getDoc(doc(db, 'publicProfiles', member.uid))).data()
    assert.equal(publicProfile.membershipPackageId, 'vip-monthly')
    assert.equal((await getDoc(doc(db, 'membershipAccess', member.uid))).data().packageId, 'vip-monthly')
    await expectDenied(
      () => getDoc(doc(db, 'membershipAccess', superadmin.uid)),
      'another member private membership access',
    )
    await expectDenied(
      () => setDoc(doc(db, 'membershipAccess', member.uid), {
        status: 'active',
        packageId: 'vip-monthly',
        expiresAt: serverTimestamp(),
      }),
      'client membership access modification',
    )

    const duplicateReferenceRequest = await paymentApiRequest(baseUrl, '/requests', member, 'POST', {
      packageId: 'basic',
      transactionReference: 'PCVIP0001',
    })
    assert.equal(duplicateReferenceRequest.status, 201)
    const duplicateReferenceApproval = await paymentApiRequest(
      baseUrl,
      `/admin/requests/${duplicateReferenceRequest.data.request.id}/verify`,
      superadmin,
      'POST',
      { transactionReference: 'PCVIP0001', confirmedAmount: 300 },
    )
    assert.equal(duplicateReferenceApproval.status, 409, 'a provider transaction may only be credited once')

    const weeklyRequest = await paymentApiRequest(baseUrl, '/requests', member, 'POST', {
      packageId: 'basic',
      transactionReference: 'PCBASIC001',
    })
    const weeklyApproval = await verifyThenApprovePayment(
      baseUrl,
      weeklyRequest.data.request.id,
      superadmin,
      'PCBASIC001',
      300,
    )
    assert.equal(weeklyApproval.status, 200)
    activeMembership = (await paymentApiRequest(baseUrl, '/me', member)).data.subscription
    assert.equal(activeMembership.packageId, 'basic')
    assert.equal(activeMembership.durationDays, 7)
    assert.equal(Date.parse(activeMembership.expiresAt) - Date.parse(activeMembership.startedAt), 7 * 24 * 60 * 60 * 1000)

    const premiumRequest = await paymentApiRequest(baseUrl, '/requests', member, 'POST', {
      packageId: 'premium',
      transactionReference: 'PCPREM001',
    })
    const premiumApproval = await verifyThenApprovePayment(
      baseUrl,
      premiumRequest.data.request.id,
      superadmin,
      'PCPREM001',
      500,
    )
    assert.equal(premiumApproval.status, 200)
    activeMembership = (await paymentApiRequest(baseUrl, '/me', member)).data.subscription
    assert.equal(activeMembership.packageId, 'premium')
    assert.equal(activeMembership.durationDays, 7)
    assert.equal(Date.parse(activeMembership.expiresAt) - Date.parse(activeMembership.startedAt), 7 * 24 * 60 * 60 * 1000)

    const vipWeeklyRequest = await paymentApiRequest(baseUrl, '/requests', member, 'POST', {
      packageId: 'vip-weekly',
      transactionReference: 'PCVIPW001',
    })
    const vipWeeklyApproval = await verifyThenApprovePayment(
      baseUrl,
      vipWeeklyRequest.data.request.id,
      superadmin,
      'PCVIPW001',
      1000,
    )
    assert.equal(vipWeeklyApproval.status, 200)
    activeMembership = (await paymentApiRequest(baseUrl, '/me', member)).data.subscription
    assert.equal(activeMembership.packageId, 'vip-weekly')
    assert.equal(activeMembership.durationDays, 7)
    assert.equal(Date.parse(activeMembership.expiresAt) - Date.parse(activeMembership.startedAt), 7 * 24 * 60 * 60 * 1000)

    const upgradeRequest = await paymentApiRequest(baseUrl, '/requests', member, 'POST', {
      packageId: 'vip-monthly',
      transactionReference: 'PCVIP0002',
    })
    const upgradeApproval = await verifyThenApprovePayment(
      baseUrl,
      upgradeRequest.data.request.id,
      superadmin,
      'PCVIP0002',
      2000,
    )
    assert.equal(upgradeApproval.status, 200)
    activeMembership = (await paymentApiRequest(baseUrl, '/me', member)).data.subscription
    assert.equal(activeMembership.packageId, 'vip-monthly')
    assert.equal(activeMembership.durationDays, 30)

    const failedRequest = await paymentApiRequest(baseUrl, '/requests', member, 'POST', {
      packageId: 'vip-monthly',
      transactionReference: 'PCFAIL001',
    })
    const rejectedPayment = await paymentApiRequest(
      baseUrl,
      `/admin/requests/${failedRequest.data.request.id}/reject`,
      superadmin,
      'POST',
      { reason: 'The transaction reference was not present in the official M-Pesa account.' },
    )
    assert.equal(rejectedPayment.status, 200)
    assert.equal((await paymentApiRequest(baseUrl, '/me', member)).data.subscription.packageId, 'vip-monthly')

    const refundRequest = await paymentApiRequest(baseUrl, '/requests', member, 'POST', {
      packageId: 'basic',
      transactionReference: 'PCREFUND01',
    })
    const refundVerification = await paymentApiRequest(
      baseUrl,
      `/admin/requests/${refundRequest.data.request.id}/verify`,
      superadmin,
      'POST',
      { transactionReference: 'PCREFUND01', confirmedAmount: 300 },
    )
    assert.equal(refundVerification.status, 200)
    const refundPending = await paymentApiRequest(
      baseUrl,
      `/admin/requests/${refundRequest.data.request.id}/reject`,
      superadmin,
      'POST',
      { reason: 'Membership request could not be approved.' },
    )
    assert.equal(refundPending.status, 200)
    let memberAccess = await paymentApiRequest(baseUrl, '/me', member)
    const pendingRefund = memberAccess.data.requests.find((request) => request.id === refundRequest.data.request.id)
    assert.equal(pendingRefund.status, 'refund_pending')
    assert.equal(pendingRefund.refundStatus, 'pending')
    const refundResolution = await paymentApiRequest(
      baseUrl,
      `/admin/requests/${refundRequest.data.request.id}/refund-resolution`,
      superadmin,
      'POST',
      { resolution: 'refunded', reason: 'Refund sent to the payer.' },
    )
    assert.equal(refundResolution.status, 200)
    memberAccess = await paymentApiRequest(baseUrl, '/me', member)
    assert.equal(memberAccess.data.requests.find((request) => request.id === refundRequest.data.request.id).refundStatus, 'refunded')

    const report = await paymentApiRequest(baseUrl, '/admin/report?packageId=vip-monthly', superadmin)
    assert.equal(report.status, 200)
    assert.equal(report.data.monthlyRevenue, 4000)
    assert.ok(report.data.subscriptions.some((subscription) => subscription.userId === member.uid && subscription.status === 'active'))
    const monthlyHistory = report.data.subscriptions.filter((subscription) => subscription.userId === member.uid)
    assert.equal(monthlyHistory.length, 2)
    assert.ok(monthlyHistory.some((subscription) => subscription.status === 'replaced'))
    assert.ok(monthlyHistory.every((subscription) => typeof subscription.startedAt === 'string'))
    assert.ok(report.data.payments.some((payment) => payment.status === 'approved' && payment.packageId === 'vip-monthly'))
    assert.ok(report.data.payments.some((payment) => payment.status === 'rejected' && payment.packageId === 'vip-monthly'))
    const fullReport = await paymentApiRequest(baseUrl, '/admin/report', superadmin)
    assert.ok(fullReport.data.payments.some((payment) => payment.status === 'approved' && payment.packageId === 'premium'))
    assert.ok(fullReport.data.payments.some((payment) => payment.status === 'approved' && payment.packageId === 'vip-weekly'))
    assert.ok(fullReport.data.payments.every((payment) => payment.subscriptionExpiresAt || payment.status !== 'approved'))
    await expireMembership(member.uid, new Date(Date.now() - 1000))
    const expiredAccess = await paymentApiRequest(baseUrl, '/me', member)
    assert.equal(expiredAccess.data.subscription.status, 'expired')
    const expiredReport = await paymentApiRequest(baseUrl, '/admin/report?packageId=vip-monthly', superadmin)
    assert.ok(expiredReport.data.subscriptions.some((subscription) => subscription.userId === member.uid && subscription.status === 'expired'))
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
}

async function main() {
  const firstEmail = 'officialmablaryyvisuals@gmail.com'
  const firstPassword = 'SmokeTest123!'
  const first = await createUserWithEmailAndPassword(auth, firstEmail, firstPassword)
  await createInitialProfile(first.user, `member${Date.now()}`)
  const privateProfileRef = doc(db, 'users', first.user.uid)
  const publicProfileRef = doc(db, 'publicProfiles', first.user.uid)
  const initialProfile = (await getDoc(privateProfileRef)).data()
  assert.equal(initialProfile.role, 'user')
  assert.equal(initialProfile.isPublic, false)
  assert.equal(initialProfile.showPhone, false)
  assert.equal(initialProfile.showEmail, false)
  assert.equal(initialProfile.showSchedule, false)

  await expectDenied(
    () => updateMemberProfile(first.user, { bio: 'Unverified edit' }),
    'unverified profile edit',
  )
  await expectDenied(
    () => addDoc(collection(db, 'posts'), {
      authorId: first.user.uid, authorName: 'Emulator Member', authorUsername: initialProfile.username,
      authorAvatarUrl: '', content: 'Unverified post', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }),
    'unverified post creation',
  )
  await expectDenied(
    () => uploadBytes(ref(storage, `profilePictures/${first.user.uid}/avatar`), new Uint8Array([1, 2, 3]), { contentType: 'image/png' }),
    'unverified profile picture upload',
    'storage/unauthorized',
  )

  await verifyEmail(first.user)
  assert.equal((await getDoc(privateProfileRef)).data().accountStatus, 'pending')
  await expectDenied(
    () => updateMemberProfile(first.user, { accountStatus: 'approved' }),
    'client account approval change',
  )
  await expectDenied(
    () => updateMemberProfile(first.user, { role: 'superadmin' }),
    'client Superadmin role assignment',
  )
  await expectDenied(
    () => updateMemberProfile(first.user, { bio: 'Unapproved edit' }),
    'verified profile edit before account approval',
  )
  await setAccountStatus(first.user.uid, 'approved')
  await expectDenied(
    () => updateMemberProfile(first.user, { bio: 'Verified but unpaid edit' }),
    'approved account without membership profile edit',
  )
  await setMembershipExpiry(first.user.uid, new Date(Date.now() + 30 * 24 * 60 * 60 * 1000))
  const upload = await uploadBytes(
    ref(storage, `profilePictures/${first.user.uid}/avatar`),
    new Uint8Array([137, 80, 78, 71]),
    { contentType: 'image/png' },
  )
  assert.equal((await listAll(ref(storage, `profilePictures/${first.user.uid}`))).items.length, 1)
  const avatarUrl = await getDownloadURL(upload.ref)
  await updateMemberProfile(first.user, {
    bio: 'A public introduction',
    avatarUrl,
    isPublic: true,
    showBio: true,
    showAvatar: false,
  })
  const publicProfile = (await getDoc(publicProfileRef)).data()
  assert.equal(publicProfile.bio, 'A public introduction')
  assert.equal('phone' in publicProfile, false)
  assert.equal('email' in publicProfile, false)
  assert.equal('availability' in publicProfile, false)
  assert.equal('avatarUrl' in publicProfile, false)
  await updateMemberProfile(first.user, {
    showPhone: true,
    showEmail: true,
    showSchedule: true,
    availability: 'Weekends',
    preferredDays: ['Sat'],
    preferredTime: 'Morning',
  })
  const sharedProfile = (await getDoc(publicProfileRef)).data()
  assert.equal(sharedProfile.phone, '5550100')
  assert.equal(sharedProfile.email, firstEmail)
  assert.equal(sharedProfile.availability, 'Weekends')
  await updateMemberProfile(first.user, { showPhone: false, showEmail: false, showSchedule: false })
  const privateFieldsProfile = (await getDoc(publicProfileRef)).data()
  assert.equal('phone' in privateFieldsProfile, false)
  assert.equal('email' in privateFieldsProfile, false)
  assert.equal('availability' in privateFieldsProfile, false)
  await updateMemberProfile(first.user, { isPublic: false })
  const hiddenProfile = (await getDoc(publicProfileRef)).data()
  assert.equal(hiddenProfile.isPublic, false)
  assert.equal('bio' in hiddenProfile, false)
  await signOut(auth)
  await expectDenied(() => getDoc(publicProfileRef), 'hidden public profile read')
  await signInWithEmailAndPassword(auth, firstEmail, firstPassword)
  await updateMemberProfile(first.user, { isPublic: true })

  await expectDenied(async () => {
    const current = (await getDoc(privateProfileRef)).data()
    await runTransaction(db, async (transaction) => {
      const next = { ...current, updatedAt: serverTimestamp() }
      const projected = { ...publicProfileFrom(next), phone: current.phone }
      transaction.set(privateProfileRef, next)
      transaction.set(publicProfileRef, projected)
    })
  }, 'unapproved phone projection')

  const ownPost = await addDoc(collection(db, 'posts'), {
    authorId: first.user.uid,
    authorName: 'Emulator Member',
    authorUsername: initialProfile.username,
    authorAvatarUrl: '',
    content: 'A verified public post',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
  const postMediaPath = `postMedia/${first.user.uid}/${ownPost.id}/0_smoke.png`
  const postAttachments = []
  for (let index = 0; index < 5; index += 1) {
    const mediaPath = `postMedia/${first.user.uid}/${ownPost.id}/${index}_smoke.png`
    const mediaUpload = await uploadBytes(
      ref(storage, mediaPath),
      new Uint8Array([137, 80, 78, 71]),
      { contentType: 'image/png' },
    )
    postAttachments.push({
      name: 'smoke.png',
      path: mediaPath,
      type: 'image',
      url: await getDownloadURL(mediaUpload.ref),
    })
  }
  postAttachments[0].url = `https://peopleconnecttest.supabase.co/storage/v1/object/public/community-post-images/${postMediaPath}`
  await updateDoc(ownPost, {
    attachments: postAttachments,
    updatedAt: serverTimestamp(),
  })
  assert.equal((await getDoc(ownPost)).data().attachments.length, 5)
  assert.equal((await listAll(ref(storage, `postMedia/${first.user.uid}/${ownPost.id}`))).items.length, 5)
  const reactionRef = doc(db, 'posts', ownPost.id, 'reactions', first.user.uid)
  await setDoc(reactionRef, { userId: first.user.uid, type: 'like', createdAt: serverTimestamp() })
  assert.equal((await getDoc(reactionRef)).exists(), true)
  assert.equal((await getDocs(query(collectionGroup(db, 'reactions'), where('userId', '==', first.user.uid)))).docs.length, 1)
  await expectDenied(
    () => setDoc(reactionRef, { userId: first.user.uid, type: 'like', createdAt: serverTimestamp() }),
    'duplicate reaction update',
  )
  const commentRef = doc(collection(db, 'posts', ownPost.id, 'comments'))
  await setDoc(commentRef, {
    authorId: first.user.uid,
    authorName: 'Emulator Member',
    authorUsername: initialProfile.username,
    authorAvatarUrl: '',
    content: 'A verified comment',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
  assert.equal((await getCountFromServer(collection(db, 'posts', ownPost.id, 'comments'))).data().count, 1)
  assert.equal((await getDocs(query(collectionGroup(db, 'comments'), where('authorId', '==', first.user.uid)))).docs.length, 1)
  await updateDoc(commentRef, { content: 'Edited comment', updatedAt: serverTimestamp() })
  const savedPostRef = doc(db, 'users', first.user.uid, 'savedPosts', ownPost.id)
  await setDoc(savedPostRef, { postId: ownPost.id, savedAt: serverTimestamp() })
  const reportRef = doc(db, 'postReports', `${ownPost.id}_${first.user.uid}`)
  await setDoc(reportRef, { postId: ownPost.id, reporterId: first.user.uid, reason: 'Test report', createdAt: serverTimestamp() })
  assert.equal((await getDoc(reportRef)).exists(), true, 'report authors should be able to remove their own reports')
  await updateDoc(ownPost, { content: 'Edited by the author', updatedAt: serverTimestamp() })

  await sendPasswordResetEmail(auth, firstEmail)
  await signOut(auth)
  const signedIn = await signInWithEmailAndPassword(auth, firstEmail, firstPassword)
  assert.equal(signedIn.user.emailVerified, true)

  await signOut(auth)
  assert.equal((await getDoc(ownPost)).data().content, 'Edited by the author')
  const secondEmail = `viewer-${Date.now()}@example.test`
  const second = await createUserWithEmailAndPassword(auth, secondEmail, firstPassword)
  await createInitialProfile(second.user, `viewer${Date.now()}`)
  await verifyEmail(second.user)
  await setAccountStatus(second.user.uid, 'approved')
  await setMembershipExpiry(second.user.uid, new Date(Date.now() + 30 * 24 * 60 * 60 * 1000))
  assert.equal((await getDoc(ownPost)).data().content, 'Edited by the author')
  await expectDenied(() => getDoc(reportRef), 'other member private post report read')
  const secondReactionRef = doc(db, 'posts', ownPost.id, 'reactions', second.user.uid)
  await setDoc(secondReactionRef, { userId: second.user.uid, type: 'like', createdAt: serverTimestamp() })
  assert.equal((await getCountFromServer(collection(db, 'posts', ownPost.id, 'reactions'))).data().count, 2)
  await expectDenied(
    () => updateDoc(ownPost, { content: 'Edited by another member', updatedAt: serverTimestamp() }),
    'non-owner post edit',
  )
  await expectDenied(
    () => uploadBytes(ref(storage, postMediaPath), new Uint8Array([1, 2, 3]), { contentType: 'image/png' }),
    'non-owner post media upload',
    'storage/unauthorized',
  )
  await expectDenied(
    () => updateDoc(commentRef, { content: 'Edited by another member', updatedAt: serverTimestamp() }),
    'non-owner comment edit',
  )

  await signOut(auth)
  await signInWithEmailAndPassword(auth, firstEmail, firstPassword)
  await deleteDoc(commentRef)
  await deleteDoc(reactionRef)
  await deleteDoc(secondReactionRef)
  assert.equal((await getDoc(commentRef)).exists(), false)
  assert.equal((await getDoc(reactionRef)).exists(), false)
  assert.equal((await getDoc(secondReactionRef)).exists(), false)
  await deleteDoc(savedPostRef)
  await deleteDoc(reportRef)
  assert.equal((await getDoc(reportRef)).exists(), false)

  // A verified owner can restore missing private/public profile records and
  // the username claim from their saved profile details.
  const recoveryPrivateRef = doc(db, 'users', first.user.uid)
  const recoveryPublicRef = doc(db, 'publicProfiles', first.user.uid)
  const recoveryPrivateData = (await getDoc(recoveryPrivateRef)).data()
  const recoveryClaimRef = doc(db, 'usernames', recoveryPrivateData.username)
  await deleteDoc(recoveryPrivateRef)
  await deleteDoc(recoveryPublicRef)
  await deleteDoc(recoveryClaimRef)
  const recoveredProfile = {
    ...recoveryPrivateData,
    accountStatus: 'pending',
    createdAt: serverTimestamp(),
    isPublic: false,
    showBio: false,
    showPhone: false,
    showEmail: false,
    showLocation: false,
    showProfession: false,
    showSkills: false,
    showSchedule: false,
    showInterests: false,
    showAvatar: false,
    termsAcceptedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }
  await runTransaction(db, async (transaction) => {
    const usernameClaim = await transaction.get(recoveryClaimRef)
    assert.equal(usernameClaim.exists(), false)
    transaction.set(recoveryClaimRef, { uid: first.user.uid, createdAt: serverTimestamp() })
    transaction.set(recoveryPrivateRef, recoveredProfile)
    transaction.set(recoveryPublicRef, publicProfileFrom(recoveredProfile))
  })
  await setAccountStatus(first.user.uid, 'approved')
  assert.equal((await getDoc(recoveryPrivateRef)).data().username, recoveryPrivateData.username)
  await updateMemberProfile(first.user, { isPublic: true, showBio: true })
  assert.equal((await getDoc(recoveryPrivateRef)).data().bio, recoveryPrivateData.bio)
  const payerEmail = `payer-${Date.now()}@example.test`
  const payer = await createUserWithEmailAndPassword(auth, payerEmail, firstPassword)
  await createInitialProfile(payer.user, `payer${Date.now()}`)
  await verifyEmail(payer.user)
  await runPaymentApiSmoke(first.user, payer.user)
  await signOut(auth)
  await signInWithEmailAndPassword(auth, firstEmail, firstPassword)
  await setMembershipExpiry(first.user.uid, new Date(Date.now() - 1000))
  await expectDenied(
    () => updateMemberProfile(first.user, { bio: 'Expired member edit' }),
    'expired membership profile edit',
  )
  console.log('Firebase and payment API emulator tests passed: four package prices/terms, pending and rejected payments, manual admin approval, duplicate reference protection, weekly/monthly upgrades, expiry enforcement, subscriber reports, profile saving/recovery, media, feed engagement, private reports, and password reset.')
  await deleteApp(app)
}

main().catch(async (error) => {
  console.error(error)
  await deleteApp(app)
  process.exitCode = 1
})
