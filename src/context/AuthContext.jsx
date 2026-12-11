import { useEffect, useMemo, useState } from 'react'
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth'
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore'
import { auth, db, isFirebaseConfigured } from '../firebase/firebase'
import { AuthContext } from './auth'
import { publicProfileFrom } from '../lib/profiles'

function makeProfileDocument(user, details = {}) {
  const createdAt = details.createdAt || serverTimestamp()
  return {
    uid: user.uid,
    email: user.email,
    fullName: details.fullName || user.displayName || '',
    username: details.username || '',
    bio: details.bio || '',
    phone: details.phone || '',
    location: details.location || '',
    availability: details.availability || '',
    preferredDays: details.preferredDays || [],
    preferredTime: details.preferredTime || '',
    interests: details.interests || [],
    avatarUrl: details.avatarUrl || user.photoURL || '',
    showPhone: details.showPhone === true,
    showSchedule: details.showSchedule !== false,
    isPublic: details.isPublic !== false,
    createdAt,
    updatedAt: serverTimestamp(),
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(isFirebaseConfigured)

  useEffect(() => {
    if (!auth) return undefined

    let profileLoadSequence = 0
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      const currentSequence = ++profileLoadSequence
      setUser(currentUser)
      if (!currentUser) {
        setProfile(null)
        setLoading(false)
        return
      }

      setLoading(true)
      try {
        const profileSnapshot = await getDoc(doc(db, 'users', currentUser.uid))
        if (currentSequence === profileLoadSequence) {
          setProfile(profileSnapshot.exists() ? profileSnapshot.data() : null)
        }
      } catch (error) {
        console.error('Unable to load account profile.', error)
        if (currentSequence === profileLoadSequence) setProfile(null)
      } finally {
        if (currentSequence === profileLoadSequence) setLoading(false)
      }
    })
    return () => {
      profileLoadSequence += 1
      unsubscribe()
    }
  }, [])

  const value = useMemo(() => ({
    user,
    profile,
    loading,
    configured: isFirebaseConfigured,
    refreshProfile: async () => {
      if (!user) return
      const profileSnapshot = await getDoc(doc(db, 'users', user.uid))
      setProfile(profileSnapshot.exists() ? profileSnapshot.data() : null)
    },
    login: (email, password) => signInWithEmailAndPassword(auth, email, password),
    logout: () => signOut(auth),
    resetPassword: (email) => sendPasswordResetEmail(auth, email),
    register: async ({ fullName, email, password }) => {
      const credential = await createUserWithEmailAndPassword(auth, email, password)
      await updateProfile(credential.user, { displayName: fullName.trim() })
      const username = `${fullName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '.')}.${credential.user.uid.slice(0, 5)}`
      const newProfile = makeProfileDocument(credential.user, { fullName: fullName.trim(), username })
      const batch = writeBatch(db)
      batch.set(doc(db, 'users', credential.user.uid), newProfile)
      batch.set(doc(db, 'publicProfiles', credential.user.uid), publicProfileFrom(newProfile))
      await batch.commit()
      setProfile(newProfile)
      await sendEmailVerification(credential.user)
    },
    saveProfile: async (updates) => {
      if (!user) throw new Error('You must be signed in to update your profile.')
      const nextProfile = makeProfileDocument(user, { ...profile, ...updates })
      const batch = writeBatch(db)
      batch.set(doc(db, 'users', user.uid), nextProfile)
      batch.set(doc(db, 'publicProfiles', user.uid), publicProfileFrom(nextProfile))
      await batch.commit()
      setProfile(nextProfile)
      return nextProfile
    },
  }), [user, profile, loading])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
