import assert from 'node:assert/strict'
import { deleteApp, initializeApp } from 'firebase/app'
import {
  applyActionCode, connectAuthEmulator, createUserWithEmailAndPassword, inMemoryPersistence,
  initializeAuth, reload, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth'
import {
  addDoc, collection, connectFirestoreEmulator, doc, getDoc, getFirestore, runTransaction,
  serverTimestamp, updateDoc,
} from 'firebase/firestore'
import { connectStorageEmulator, getDownloadURL, getStorage, ref, uploadBytes } from 'firebase/storage'
import { publicProfileFrom } from './src/lib/profiles.js'

const projectId = 'demo-people-connect'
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

async function createInitialProfile(user, username) {
  const profile = {
    uid: user.uid,
    email: user.email,
    fullName: 'Emulator Member',
    role: 'user',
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

async function main() {
  const firstEmail = `member-${Date.now()}@example.test`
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
  const upload = await uploadBytes(
    ref(storage, `profilePictures/${first.user.uid}/avatar`),
    new Uint8Array([137, 80, 78, 71]),
    { contentType: 'image/png' },
  )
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
  await updateDoc(ownPost, { content: 'Edited by the author', updatedAt: serverTimestamp() })

  await sendPasswordResetEmail(auth, firstEmail)
  await signOut(auth)
  const signedIn = await signInWithEmailAndPassword(auth, firstEmail, firstPassword)
  assert.equal(signedIn.user.emailVerified, true)

  await signOut(auth)
  assert.equal((await getDoc(ownPost)).data().content, 'Edited by the author')
  const secondEmail = `viewer-${Date.now()}@example.test`
  const second = await createUserWithEmailAndPassword(auth, secondEmail, firstPassword)
  await verifyEmail(second.user)
  assert.equal((await getDoc(ownPost)).data().content, 'Edited by the author')
  await expectDenied(
    () => updateDoc(ownPost, { content: 'Edited by another member', updatedAt: serverTimestamp() }),
    'non-owner post edit',
  )

  await signOut(auth)
  console.log('Firebase emulator smoke tests passed: registration, verification, login, profile publishing/privacy, photo upload, post creation/edit permissions, and password reset.')
  await deleteApp(app)
}

main().catch(async (error) => {
  console.error(error)
  await deleteApp(app)
  process.exitCode = 1
})
