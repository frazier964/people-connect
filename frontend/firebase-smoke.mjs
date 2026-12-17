import assert from 'node:assert/strict'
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
  await verifyEmail(second.user)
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
  assert.equal((await getDoc(recoveryPrivateRef)).data().username, recoveryPrivateData.username)
  await updateMemberProfile(first.user, { isPublic: true, showBio: true })
  assert.equal((await getDoc(recoveryPrivateRef)).data().bio, recoveryPrivateData.bio)
  console.log('Firebase emulator smoke tests passed: registration, verification, profile saving and recovery, profile privacy and projection, profile/post media listing, post reactions, comments, saved posts, private report ownership/deletion, and password reset.')
  await deleteApp(app)
}

main().catch(async (error) => {
  console.error(error)
  await deleteApp(app)
  process.exitCode = 1
})
