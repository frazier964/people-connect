import { useEffect, useMemo, useState } from 'react'
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth'
import {
  collection, doc, getDoc, getDocs, limit, onSnapshot, query, runTransaction, serverTimestamp, where,
} from 'firebase/firestore'
import { auth, db, isFirebaseConfigured } from '../firebase/firebase'
import { AuthContext } from './auth'
import { isValidUsername, normalizeUsername } from '../lib/profileValues'
import { publicProfileFrom } from '../lib/profiles'

function usernameError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

async function publicUsernameIsTaken(username, exceptUid = '') {
  const matches = await getDocs(query(
    collection(db, 'publicProfiles'),
    where('username', '==', username),
    where('isPublic', '==', true),
    limit(2),
  ))
  return matches.docs.some((item) => item.id !== exceptUid)
}

function makeProfileDocument(user, details = {}) {
  const profile = {
    uid: user.uid,
    email: user.email || '',
    fullName: details.fullName?.trim() || user.displayName || '',
    role: 'user',
    username: details.username || '',
    bio: details.bio || '',
    phone: details.phone || '',
    location: details.location || '',
    profession: details.profession || '',
    skills: details.skills || [],
    availability: details.availability || '',
    preferredDays: details.preferredDays || [],
    preferredTime: details.preferredTime || '',
    interests: details.interests || [],
    avatarUrl: details.avatarUrl || user.photoURL || '',
    showBio: details.showBio === true,
    showPhone: details.showPhone === true,
    showEmail: details.showEmail === true,
    showLocation: details.showLocation === true,
    showProfession: details.showProfession === true,
    showSkills: details.showSkills === true,
    showSchedule: details.showSchedule === true,
    showInterests: details.showInterests === true,
    showAvatar: details.showAvatar === true,
    isPublic: details.isPublic === true,
    createdAt: details.createdAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  }
  for (const field of ['accountStatus', 'accountDecisionReason', 'accountDecisionBy', 'accountDecisionAt']) {
    if (Object.prototype.hasOwnProperty.call(details, field)) profile[field] = details[field]
  }
  if (details.termsAcceptedAt) profile.termsAcceptedAt = details.termsAcceptedAt
  return profile
}

function recoverProfileFromPublicDocument(user, publicProfile) {
  const has = (field) => Object.prototype.hasOwnProperty.call(publicProfile, field)
  return {
    uid: user.uid,
    email: user.email || '',
    fullName: publicProfile.fullName || user.displayName || '',
    role: 'user',
    accountStatus: 'pending',
    username: publicProfile.username || '',
    bio: publicProfile.bio || '',
    phone: publicProfile.phone || '',
    location: publicProfile.location || '',
    profession: publicProfile.profession || '',
    skills: publicProfile.skills || [],
    availability: publicProfile.availability || '',
    preferredDays: publicProfile.preferredDays || [],
    preferredTime: publicProfile.preferredTime || '',
    interests: publicProfile.interests || [],
    avatarUrl: publicProfile.avatarUrl || user.photoURL || '',
    showBio: has('bio'),
    showPhone: has('phone'),
    showEmail: has('email') && publicProfile.email === user.email,
    showLocation: has('location'),
    showProfession: has('profession'),
    showSkills: has('skills'),
    showSchedule: has('availability') || has('preferredDays') || has('preferredTime'),
    showInterests: has('interests'),
    showAvatar: has('avatarUrl'),
    isPublic: publicProfile.isPublic === true,
    createdAt: publicProfile.createdAt,
    updatedAt: publicProfile.updatedAt,
    ...(publicProfile.membershipPackageId ? { membershipPackageId: publicProfile.membershipPackageId } : {}),
    ...(publicProfile.membershipPackageName ? { membershipPackageName: publicProfile.membershipPackageName } : {}),
    ...(publicProfile.membershipExpiresAt ? { membershipExpiresAt: publicProfile.membershipExpiresAt } : {}),
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [emailVerified, setEmailVerified] = useState(false)
  const [registrationPending, setRegistrationPending] = useState(false)
  const [loading, setLoading] = useState(isFirebaseConfigured)

  useEffect(() => {
    if (!auth) return undefined

    let profileLoadSequence = 0
    let unsubscribeProfile = null
    const unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
      const currentSequence = ++profileLoadSequence
      unsubscribeProfile?.()
      unsubscribeProfile = null
      setUser(currentUser)
      setEmailVerified(currentUser?.emailVerified === true)
      if (!currentUser) {
        setProfile(null)
        setLoading(false)
        return
      }

      setLoading(true)
      unsubscribeProfile = onSnapshot(doc(db, 'users', currentUser.uid), (profileSnapshot) => {
        if (currentSequence !== profileLoadSequence) return
        setProfile(profileSnapshot.exists() ? profileSnapshot.data() : null)
        setLoading(false)
      }, (error) => {
        console.error('Unable to load account profile.', error)
        if (currentSequence !== profileLoadSequence) return
        setProfile(null)
        setLoading(false)
      })
    })
    return () => {
      profileLoadSequence += 1
      unsubscribeProfile?.()
      unsubscribeAuth()
    }
  }, [])

  const value = useMemo(() => ({
    user,
    profile,
    emailVerified,
    registrationPending,
    loading,
    configured: isFirebaseConfigured,
    refreshProfile: async () => {
      if (!user) return null
      const profileSnapshot = await getDoc(doc(db, 'users', user.uid))
      const nextProfile = profileSnapshot.exists() ? profileSnapshot.data() : null
      setProfile(nextProfile)
      return nextProfile
    },
    refreshAuthUser: async () => {
      const currentUser = auth.currentUser
      if (!currentUser) return false
      await reload(currentUser)
      await currentUser.getIdToken(true)
      setUser(currentUser)
      setEmailVerified(currentUser.emailVerified === true)
      return currentUser.emailVerified === true
    },
    resendVerification: async () => {
      if (!auth.currentUser) throw new Error('Sign in before requesting a verification email.')
      await sendEmailVerification(auth.currentUser)
    },
    login: async (email, password) => {
      await setPersistence(auth, browserLocalPersistence)
      return signInWithEmailAndPassword(auth, email.trim(), password)
    },
    logout: () => signOut(auth),
    resetPassword: (email) => sendPasswordResetEmail(auth, email.trim()),
    register: async (details) => {
      const username = normalizeUsername(details.username)
      const fullName = details.fullName?.trim() || ''
      if (!fullName) throw new Error('Enter your full name before registering.')
      if (!isValidUsername(username)) {
        throw usernameError('username/invalid', 'Use a username with 3–100 letters, numbers, dots, underscores, or hyphens.')
      }
      if (details.password !== details.confirmPassword) {
        throw new Error('Your passwords do not match.')
      }
      if (details.termsAccepted !== true) {
        throw new Error('Accept the Terms and Conditions to create your account.')
      }
      if (await publicUsernameIsTaken(username)) {
        throw usernameError('username/already-exists', 'That username is already taken. Please choose another.')
      }

      setRegistrationPending(true)
      try {
        await setPersistence(auth, browserLocalPersistence)
        const credential = await createUserWithEmailAndPassword(auth, details.email.trim(), details.password)
        const newProfile = makeProfileDocument(credential.user, {
          fullName,
          username,
          phone: details.phone?.trim() || '',
          accountStatus: 'pending',
          isPublic: false,
          termsAcceptedAt: serverTimestamp(),
        })
        const claimRef = doc(db, 'usernames', username)
        try {
          await updateProfile(credential.user, { displayName: fullName })
          await runTransaction(db, async (transaction) => {
            const claimSnapshot = await transaction.get(claimRef)
            if (claimSnapshot.exists()) {
              throw usernameError('username/already-exists', 'That username is already taken. Please choose another.')
            }
            transaction.set(claimRef, { uid: credential.user.uid, createdAt: serverTimestamp() })
            transaction.set(doc(db, 'users', credential.user.uid), newProfile)
            transaction.set(doc(db, 'publicProfiles', credential.user.uid), publicProfileFrom(newProfile))
          })
        } catch (error) {
          try {
            await deleteUser(credential.user)
          } catch (cleanupError) {
            console.error('Unable to remove the incomplete authentication account.', cleanupError)
          }
          throw error
        }
        setProfile(newProfile)
        try {
          await sendEmailVerification(credential.user)
          return { verificationSent: true }
        } catch (error) {
          console.error('Account created, but verification email could not be sent.', error)
          return { verificationSent: false }
        }
      } finally {
        setRegistrationPending(false)
      }
    },
    saveProfile: async (updates) => {
      if (!user) throw new Error('You must be signed in to update your profile.')
      // Firestore checks the ID token's email_verified claim. Refresh it first
      // so a recently verified session is not rejected with permission-denied.
      await reload(user)
      const freshToken = await user.getIdTokenResult(true)
      if (!user.emailVerified || freshToken.claims.email_verified !== true) {
        setEmailVerified(false)
        throw usernameError('auth/email-not-verified', 'Verify your email, then sign out and back in before saving your profile.')
      }
      setEmailVerified(true)
      // Build the save from Firestore's latest copy so fields omitted from the
      // form (and the original creation/terms timestamps) are never replaced
      // by stale or incomplete React state.
      const profileRef = doc(db, 'users', user.uid)
      const publicProfileRef = doc(db, 'publicProfiles', user.uid)
      const currentProfileSnapshot = await getDoc(profileRef)
      let currentProfile = currentProfileSnapshot.exists() ? currentProfileSnapshot.data() : null
      if (!currentProfile) {
        const publicProfileSnapshot = await getDoc(publicProfileRef)
        const recovered = publicProfileSnapshot.exists()
          ? recoverProfileFromPublicDocument(user, publicProfileSnapshot.data())
          : {}
        const recoveryUsername = normalizeUsername(updates.username ?? recovered.username ?? '')
        if (!isValidUsername(recoveryUsername)) {
          throw usernameError('username/invalid', 'Add a valid username before saving your profile.')
        }
        const privateProfile = makeProfileDocument(user, {
          ...recovered,
          ...updates,
          role: 'user',
          username: recoveryUsername,
          createdAt: recovered.createdAt || serverTimestamp(),
          termsAcceptedAt: serverTimestamp(),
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
        })
        const recoveryClaimRef = doc(db, 'usernames', recoveryUsername)
        // Recreate missing records through the same verified, private-by-
        // default transaction used for new accounts. The form supplies the
        // profile details when both Firestore profile documents are absent.
        await runTransaction(db, async (transaction) => {
          const [existingProfile, usernameClaim] = await Promise.all([
            transaction.get(profileRef),
            transaction.get(recoveryClaimRef),
          ])
          if (existingProfile.exists()) return
          if (usernameClaim.exists() && usernameClaim.data().uid !== user.uid) {
            throw usernameError('username/already-exists', 'That username is already taken. Please choose another.')
          }
          if (!usernameClaim.exists()) {
            transaction.set(recoveryClaimRef, { uid: user.uid, createdAt: serverTimestamp() })
          }
          transaction.set(profileRef, privateProfile)
          transaction.set(publicProfileRef, publicProfileFrom(privateProfile))
        })
        const restoredSnapshot = await getDoc(profileRef)
        if (!restoredSnapshot.exists()) throw new Error('Your profile could not be restored. Please try again.')
        currentProfile = restoredSnapshot.data()
      }
      const username = normalizeUsername(updates.username ?? currentProfile.username ?? '')
      if (!isValidUsername(username)) {
        throw usernameError('username/invalid', 'Use a username with 3–100 letters, numbers, dots, underscores, or hyphens.')
      }
      const currentUsername = normalizeUsername(currentProfile.username || '')
      const nextProfile = makeProfileDocument(user, {
        ...currentProfile,
        ...updates,
        role: 'user',
        username,
      })
      const nextClaimRef = doc(db, 'usernames', username)
      const previousClaimRef = currentUsername && currentUsername !== username
        ? doc(db, 'usernames', currentUsername)
        : null
      await runTransaction(db, async (transaction) => {
        const nextClaim = await transaction.get(nextClaimRef)
        const previousClaim = previousClaimRef ? await transaction.get(previousClaimRef) : null
        if (nextClaim.exists() && nextClaim.data().uid !== user.uid) {
          throw usernameError('username/already-exists', 'That username is already taken. Please choose another.')
        }
        if (!nextClaim.exists()) {
          transaction.set(nextClaimRef, { uid: user.uid, createdAt: serverTimestamp() })
        }
        if (previousClaim?.exists() && previousClaim.data().uid === user.uid) {
          transaction.delete(previousClaimRef)
        }
        transaction.set(profileRef, nextProfile)
        transaction.set(doc(db, 'publicProfiles', user.uid), publicProfileFrom(nextProfile))
      })
      const savedProfileSnapshot = await getDoc(profileRef)
      const savedProfile = savedProfileSnapshot.exists() ? savedProfileSnapshot.data() : nextProfile
      setProfile(savedProfile)
      return savedProfile
    },
  }), [user, profile, emailVerified, registrationPending, loading])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
