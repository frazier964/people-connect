import { useEffect, useMemo, useState } from 'react'
import { deleteUser, EmailAuthProvider, reauthenticateWithCredential } from 'firebase/auth'
import {
  collection, doc, getDoc, getDocs, query, where, writeBatch,
} from 'firebase/firestore'
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage'
import {
  ArrowUpRight, Bell, CalendarDays, Check, CheckCircle2, X, ChevronRight, Clock3,
  Eye, EyeOff, FileText, Globe2, ImagePlus, LoaderCircle, LockKeyhole, Mail, MapPin,
  Phone, Settings, ShieldCheck, Sparkles, Tag, Trash2, UserRound, UsersRound,
} from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { auth, db, storage } from '../firebase/firebase'
import { useAuth } from '../context/auth'
import { isValidUsername, normalizeUsername, parseCommaSeparatedList } from '../lib/profileValues'
import {
  fetchProfilesByIds, removeConnection, updateConnectionRequest,
} from '../lib/connections'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const EMPTY_LIST = []
const TABS = [
  { id: 'overview', label: 'Overview', icon: Sparkles },
  { id: 'profile', label: 'My profile', icon: UserRound },
  { id: 'connections', label: 'Connections', icon: UsersRound },
  { id: 'requests', label: 'Requests', icon: Bell },
  { id: 'settings', label: 'Settings', icon: Settings },
]

function initials(name = '') {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'PC'
}

function ProfileAvatar({ profile, large = false }) {
  return (
    <span className={`avatar ${large ? 'avatar-large' : ''}`}>
      {profile?.avatarUrl ? <img alt="" src={profile.avatarUrl} /> : <span>{initials(profile?.fullName)}</span>}
    </span>
  )
}

function profileFormFrom(profile) {
  return {
    fullName: profile?.fullName || '',
    username: profile?.username || '',
    bio: profile?.bio || '',
    phone: profile?.phone || '',
    location: profile?.location || '',
    profession: profile?.profession || '',
    skills: (profile?.skills || []).join(', '),
    availability: profile?.availability || '',
    preferredDays: profile?.preferredDays || [],
    preferredTime: profile?.preferredTime || '',
    interests: (profile?.interests || []).join(', '),
    showBio: profile?.showBio === true,
    showPhone: profile?.showPhone === true,
    showEmail: profile?.showEmail === true,
    showLocation: profile?.showLocation === true,
    showProfession: profile?.showProfession === true,
    showSkills: profile?.showSkills === true,
    showSchedule: profile?.showSchedule === true,
    showInterests: profile?.showInterests === true,
    showAvatar: profile?.showAvatar === true,
    isPublic: profile?.isPublic === true,
  }
}

function ProfileEditor({ profile, notify }) {
  const { saveProfile } = useAuth()
  const [form, setForm] = useState(() => profileFormFrom(profile))
  const [formProfile, setFormProfile] = useState(profile)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)

  if (formProfile !== profile && !dirty) {
    setFormProfile(profile)
    setForm(profileFormFrom(profile))
  }

  function update(event) {
    const { name, value, type, checked } = event.target
    setDirty(true)
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }))
  }

  function getProfileUpdates(overrides = {}) {
    const nextForm = { ...form, ...overrides }
    return {
      ...nextForm,
      fullName: nextForm.fullName.trim(),
      username: normalizeUsername(nextForm.username),
      bio: nextForm.bio.trim(),
      phone: nextForm.phone.trim(),
      location: nextForm.location.trim(),
      profession: nextForm.profession.trim(),
      skills: parseCommaSeparatedList(nextForm.skills),
      availability: nextForm.availability.trim(),
      interests: parseCommaSeparatedList(nextForm.interests),
      preferredDays: nextForm.preferredDays,
    }
  }

  async function uploadAvatar(event) {
    const file = event.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) {
      notify('Choose an image file.', 'error')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      notify('Images must be smaller than 5 MB.', 'error')
      return
    }
    setUploading(true)
    try {
      const imageRef = ref(storage, `profilePictures/${auth.currentUser.uid}/avatar`)
      await uploadBytes(imageRef, file, { contentType: file.type })
      const avatarUrl = await getDownloadURL(imageRef)
      await saveProfile({ avatarUrl })
      notify('Profile photo updated.')
    } catch (error) {
      notify(error.message || 'Unable to upload that image.', 'error')
    } finally {
      setUploading(false)
      event.target.value = ''
    }
  }

  async function submit(event) {
    event.preventDefault()
    if (!form.fullName.trim()) {
      notify('Add your name before saving.', 'error')
      return
    }
    if (!isValidUsername(normalizeUsername(form.username))) {
      notify('Use a username with 3–100 letters, numbers, dots, underscores, or hyphens.', 'error')
      return
    }
    setSaving(true)
    try {
      const nextProfile = await saveProfile(getProfileUpdates())
      setForm(profileFormFrom(nextProfile))
      setDirty(false)
      notify('Your profile has been saved.')
    } catch (error) {
      notify(error.message || 'Unable to save your profile.', 'error')
    } finally {
      setSaving(false)
    }
  }

  function toggleDay(day) {
    setDirty(true)
    setForm((current) => ({
      ...current,
      preferredDays: current.preferredDays.includes(day)
        ? current.preferredDays.filter((item) => item !== day)
        : [...current.preferredDays, day],
    }))
  }

  return (
    <form className="account-form" onSubmit={submit}>
      <section className="editor-section photo-editor">
        <div className="section-title"><span className="settings-icon"><ImagePlus size={17} /></span><div><h3>Your photo</h3><p>Make your profile feel like you.</p></div></div>
        <div className="photo-control">
          <ProfileAvatar large profile={profile} />
          <div><label className="button button-outline upload-button">{uploading ? <LoaderCircle className="spin" size={15} /> : <ImagePlus size={15} />} {uploading ? 'Uploading…' : 'Upload a photo'}<input accept="image/*" hidden onChange={uploadAvatar} type="file" /></label><small>JPG, PNG or WebP · max 5 MB</small></div>
        </div>
      </section>

      <section className="editor-section">
        <div className="section-title"><span className="settings-icon"><UserRound size={17} /></span><div><h3>The basics</h3><p>Help people know who they’re meeting.</p></div></div>
        <div className="form-grid">
          <label>Full name<input autoComplete="name" maxLength="80" name="fullName" onChange={update} placeholder="Your name" required value={form.fullName} /></label>
          <label>Username<span className="input-prefix"><span>@</span><input autoComplete="username" maxLength="100" minLength="3" name="username" onChange={update} pattern="[A-Za-z0-9](?:[A-Za-z0-9._]|-){2,99}" placeholder="yourname" required value={form.username} /></span></label>
          <label className="wide-field">A little about you<textarea maxLength="240" name="bio" onChange={update} placeholder="What are you curious about? What would you like to connect over?" rows="4" value={form.bio} /><small className="field-counter">{form.bio.length}/240</small></label>
          <label>Location<input maxLength="100" name="location" onChange={update} placeholder="City, country" value={form.location} /></label>
          <label>Phone number<input autoComplete="tel" maxLength="40" name="phone" onChange={update} placeholder="Your number" type="tel" value={form.phone} /></label>
          <label>Interests <span className="field-hint">Separate with commas</span><input maxLength="300" name="interests" onChange={update} placeholder="Design, hiking, climate..." value={form.interests} /></label>
          <label>Profession or occupation <span className="field-hint">Optional</span><input maxLength="100" name="profession" onChange={update} placeholder="e.g. Product designer" value={form.profession} /></label>
          <label>Skills <span className="field-hint">Optional · separate with commas</span><input maxLength="300" name="skills" onChange={update} placeholder="Design, coaching, writing" value={form.skills} /></label>
        </div>
      </section>

      <section className="editor-section">
        <div className="section-title"><span className="settings-icon"><CalendarDays size={17} /></span><div><h3>Availability</h3><p>Share when you’re open to connecting.</p></div></div>
        <div className="form-grid">
          <label>Availability<input maxLength="100" name="availability" onChange={update} placeholder="e.g. Weekday evenings" value={form.availability} /></label>
          <label>Preferred time<select name="preferredTime" onChange={update} value={form.preferredTime}><option value="">Choose a time</option><option>Morning</option><option>Afternoon</option><option>Evening</option><option>Flexible</option></select></label>
          <div className="wide-field day-picker-wrap"><span className="form-label">Preferred days</span><div className="day-picker">{DAYS.map((day) => <button aria-pressed={form.preferredDays.includes(day)} className={form.preferredDays.includes(day) ? 'selected' : ''} key={day} onClick={() => toggleDay(day)} type="button">{day}</button>)}</div></div>
        </div>
      </section>

      <section className="editor-section">
        <div className="section-title"><span className="settings-icon"><ShieldCheck size={17} /></span><div><h3>Privacy & visibility</h3><p>You’re in control of what people can see.</p></div></div>
        <div className="privacy-options">
          <label className="privacy-option"><span className="privacy-option-icon"><Globe2 size={17} /></span><span className="privacy-option-copy"><strong>Publish my profile</strong><small>Your name and username appear in public discovery.</small></span><input checked={form.isPublic} name="isPublic" onChange={update} type="checkbox" /><i className="toggle-switch" /></label>
          <label className="privacy-option"><span className="privacy-option-icon"><FileText size={17} /></span><span className="privacy-option-copy"><strong>Show my biography</strong><small>Share your personal introduction.</small></span><input checked={form.showBio} name="showBio" onChange={update} type="checkbox" /><i className="toggle-switch" /></label>
          <label className="privacy-option"><span className="privacy-option-icon"><Phone size={17} /></span><span className="privacy-option-copy"><strong>Show my phone number</strong><small>Private until you turn this on.</small></span><input checked={form.showPhone} name="showPhone" onChange={update} type="checkbox" /><i className="toggle-switch" /></label>
          <label className="privacy-option"><span className="privacy-option-icon"><Mail size={17} /></span><span className="privacy-option-copy"><strong>Show my email address</strong><small>Private until you turn this on.</small></span><input checked={form.showEmail} name="showEmail" onChange={update} type="checkbox" /><i className="toggle-switch" /></label>
          <label className="privacy-option"><span className="privacy-option-icon"><MapPin size={17} /></span><span className="privacy-option-copy"><strong>Show my location</strong><small>Share your city or region.</small></span><input checked={form.showLocation} name="showLocation" onChange={update} type="checkbox" /><i className="toggle-switch" /></label>
          <label className="privacy-option"><span className="privacy-option-icon"><UserRound size={17} /></span><span className="privacy-option-copy"><strong>Show my profession</strong><small>Share your occupation with the community.</small></span><input checked={form.showProfession} name="showProfession" onChange={update} type="checkbox" /><i className="toggle-switch" /></label>
          <label className="privacy-option"><span className="privacy-option-icon"><Tag size={17} /></span><span className="privacy-option-copy"><strong>Show my skills</strong><small>Share your skills with the community.</small></span><input checked={form.showSkills} name="showSkills" onChange={update} type="checkbox" /><i className="toggle-switch" /></label>
          <label className="privacy-option"><span className="privacy-option-icon"><Clock3 size={17} /></span><span className="privacy-option-copy"><strong>Show my availability</strong><small>Your days and times are private until enabled.</small></span><input checked={form.showSchedule} name="showSchedule" onChange={update} type="checkbox" /><i className="toggle-switch" /></label>
          <label className="privacy-option"><span className="privacy-option-icon"><Sparkles size={17} /></span><span className="privacy-option-copy"><strong>Show my interests</strong><small>Share the topics you enjoy.</small></span><input checked={form.showInterests} name="showInterests" onChange={update} type="checkbox" /><i className="toggle-switch" /></label>
          <label className="privacy-option"><span className="privacy-option-icon"><ImagePlus size={17} /></span><span className="privacy-option-copy"><strong>Show my profile photo</strong><small>Display your uploaded photo publicly.</small></span><input checked={form.showAvatar} name="showAvatar" onChange={update} type="checkbox" /><i className="toggle-switch" /></label>
        </div>
      </section>
      <div className="form-actions"><span>Your changes only update your profile.</span><button className="button button-primary" disabled={saving} type="submit">{saving ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />} Save changes</button></div>
    </form>
  )
}

function Overview({ profile, connections, requests, setTab }) {
  const completionFields = ['fullName', 'username', 'bio', 'location', 'interests', 'availability']
  const completed = completionFields.filter((key) => Array.isArray(profile?.[key]) ? profile[key].length > 0 : Boolean(profile?.[key])).length
  const completion = Math.round((completed / completionFields.length) * 100)
  return (
    <div className="overview-content">
      <section className="welcome-panel">
        <div><p className="eyebrow">YOUR PEOPLE CONNECT</p><h2>Welcome in, {profile?.fullName?.split(' ')[0] || 'friend'}.</h2><p>Your next meaningful connection could be one profile away.</p></div>
        <div className="welcome-ornament"><Sparkles size={26} /></div>
      </section>
      <div className="overview-stats">
        <button className="overview-stat" onClick={() => setTab('connections')} type="button"><span className="overview-stat-icon"><UsersRound size={17} /></span><strong>{connections.length}</strong><small>Connections</small><ChevronRight size={15} /></button>
        <button className="overview-stat" onClick={() => setTab('requests')} type="button"><span className="overview-stat-icon gold-icon"><Bell size={17} /></span><strong>{requests.incoming.length}</strong><small>New requests</small><ChevronRight size={15} /></button>
        <button className="overview-stat" onClick={() => setTab('profile')} type="button"><span className="overview-stat-icon blue-icon"><Eye size={17} /></span><strong>{completion}%</strong><small>Profile complete</small><ChevronRight size={15} /></button>
      </div>
      <section className="account-panel completion-panel">
        <div className="panel-heading"><div><p className="eyebrow">MAKE A GREAT FIRST IMPRESSION</p><h3>Your profile, at a glance</h3></div><button className="text-button" onClick={() => setTab('profile')} type="button">Edit profile <ArrowUpRight size={15} /></button></div>
        <div className="completion-meter"><div className="completion-ring" style={{ '--progress': `${completion * 3.6}deg` }}><span>{completion}%</span></div><div><strong>{completion === 100 ? 'Looking good!' : 'You’re off to a good start.'}</strong><p>A complete profile helps the right people find you.</p><div className="completion-progress"><span style={{ width: `${completion}%` }} /></div></div></div>
        <div className="checklist">{completionFields.map((field) => {
          const value = profile?.[field]
          const done = Array.isArray(value) ? value.length > 0 : Boolean(value)
          return <span className={done ? 'done' : ''} key={field}>{done ? <CheckCircle2 size={14} /> : <span className="check-empty" />}{field === 'fullName' ? 'Name' : field === 'interests' ? 'Interests' : field[0].toUpperCase() + field.slice(1)}</span>
        })}</div>
      </section>
      <section className="account-panel visibility-panel">
        <div className="visibility-status-icon">{profile?.isPublic ? <Eye size={18} /> : <EyeOff size={18} />}</div>
        <div><strong>Your profile is {profile?.isPublic ? 'visible' : 'hidden'}</strong><p>{profile?.isPublic ? 'People can discover your profile and send a connection request.' : 'You’re not showing up in discovery right now.'}</p></div>
        <button className="button button-outline small-button" onClick={() => setTab('profile')} type="button">Manage visibility</button>
      </section>
    </div>
  )
}

function RequestList({ requests, notify }) {
  const [people, setPeople] = useState({})
  const [busyId, setBusyId] = useState('')
  const incoming = requests.incoming ?? EMPTY_LIST
  const outgoing = requests.outgoing ?? EMPTY_LIST

  useEffect(() => {
    const ids = [...new Set([...incoming.map((item) => item.senderId), ...outgoing.map((item) => item.recipientId)])]
    if (!ids.length) return
    fetchProfilesByIds(ids).then((profiles) => {
      setPeople(Object.fromEntries(profiles.map((person) => [person.uid, person])))
    }).catch((error) => notify(error.message || 'Unable to load request profiles.', 'error'))
  }, [incoming, outgoing, notify])

  async function respond(request, status) {
    setBusyId(request.id)
    try {
      await updateConnectionRequest(request, status)
      notify(status === 'accepted' ? 'Connection request accepted.' : status === 'rejected' ? 'Request declined.' : 'Request canceled.')
    } catch (error) {
      notify(error.message || 'Unable to update that request.', 'error')
    } finally {
      setBusyId('')
    }
  }

  return (
    <div className="requests-content">
      <section className="account-panel request-group">
        <div className="panel-heading"><div><p className="eyebrow">IN YOUR INBOX</p><h3>Received requests <span className="count-badge">{incoming.length}</span></h3></div></div>
        {incoming.length ? incoming.map((request) => {
          const person = people[request.senderId] || { fullName: 'People Connect member' }
          return <div className="request-row" key={request.id}><ProfileAvatar profile={person} /><div className="request-person"><strong>{person.fullName}</strong><small>@{person.username || 'member'} wants to connect</small></div><div className="request-actions"><button className="button button-primary small-button" disabled={busyId === request.id} onClick={() => respond(request, 'accepted')} type="button">{busyId === request.id ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />} Accept</button><button aria-label={`Decline request from ${person.fullName}`} className="icon-button" disabled={busyId === request.id} onClick={() => respond(request, 'rejected')} type="button"><X size={17} /></button></div></div>
        }) : <div className="empty-inline"><Bell size={18} /><span>No new requests just yet.</span></div>}
      </section>
      <section className="account-panel request-group">
        <div className="panel-heading"><div><p className="eyebrow">WAITING ON A REPLY</p><h3>Sent requests <span className="count-badge">{outgoing.length}</span></h3></div></div>
        {outgoing.length ? outgoing.map((request) => {
          const person = people[request.recipientId] || { fullName: 'People Connect member' }
          return <div className="request-row" key={request.id}><ProfileAvatar profile={person} /><div className="request-person"><strong>{person.fullName}</strong><small>@{person.username || 'member'} · Pending</small></div><button className="button button-outline small-button" disabled={busyId === request.id} onClick={() => respond(request, 'canceled')} type="button">Cancel request</button></div>
        }) : <div className="empty-inline"><UsersRound size={18} /><span>You haven’t sent a request yet.</span></div>}
      </section>
    </div>
  )
}

function ConnectionsList({ connections, notify }) {
  const [people, setPeople] = useState([])
  const [busyId, setBusyId] = useState('')
  useEffect(() => {
    const ids = [...new Set(connections.flatMap((item) => item.participants))]
    if (!ids.length) return
    fetchProfilesByIds(ids).then(setPeople).catch((error) => notify(error.message || 'Unable to load connections.', 'error'))
  }, [connections, notify])

  async function disconnect(connection) {
    setBusyId(connection.id)
    try {
      await removeConnection(connection)
      notify('Connection removed.')
    } catch (error) {
      notify(error.message || 'Unable to remove that connection.', 'error')
    } finally {
      setBusyId('')
    }
  }

  const profileById = useMemo(() => Object.fromEntries(people.map((person) => [person.uid, person])), [people])
  if (!connections.length) return <div className="account-panel empty-connections"><span className="empty-illustration"><UsersRound size={25} /></span><h3>Your connections are waiting to happen.</h3><p>Explore the community and send a request to someone you’d like to know.</p><a className="button button-primary" href="/"><Globe2 size={16} /> Explore people</a></div>
  return <div className="connection-list">{connections.map((connection) => {
    const otherId = connection.participants.find((id) => id !== auth.currentUser?.uid) || connection.participants[0]
    const person = profileById[otherId] || { uid: otherId, fullName: 'People Connect member' }
    return <article className="account-panel connection-row" key={connection.id}><ProfileAvatar profile={person} /><div className="request-person"><strong>{person.fullName}</strong><small>@{person.username || 'member'}{person.location ? ` · ${person.location}` : ''}</small></div>{person.bio && <p className="connection-bio">{person.bio}</p>}<button aria-label={`Remove ${person.fullName} as a connection`} className="icon-button" disabled={busyId === connection.id} onClick={() => disconnect(connection)} type="button">{busyId === connection.id ? <LoaderCircle className="spin" size={16} /> : <Trash2 size={16} />}</button></article>
  })}</div>
}

function AccountSettings({ profile, notify }) {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)

  async function deleteAccount(event) {
    event.preventDefault()
    if (confirmation !== 'DELETE') {
      notify('Type DELETE to confirm account removal.', 'error')
      return
    }
    if (!auth.currentUser?.email || !password) {
      notify('Enter your password to confirm it’s you.', 'error')
      return
    }
    setBusy(true)
    try {
      const credential = EmailAuthProvider.credential(auth.currentUser.email, password)
      await reauthenticateWithCredential(auth.currentUser, credential)

      const uid = auth.currentUser.uid
      const [sent, received, connectionSnapshot, receivedNotificationSnapshot, sentNotificationSnapshot, postSnapshot] = await Promise.all([
        getDocs(query(collection(db, 'connectionRequests'), where('senderId', '==', uid))),
        getDocs(query(collection(db, 'connectionRequests'), where('recipientId', '==', uid))),
        getDocs(query(collection(db, 'connections'), where('participants', 'array-contains', uid))),
        getDocs(query(collection(db, 'notifications'), where('recipientId', '==', uid))),
        getDocs(query(collection(db, 'notifications'), where('senderId', '==', uid))),
        getDocs(query(collection(db, 'posts'), where('authorId', '==', uid))),
      ])
      const [postChildren, savedPostSnapshot] = await Promise.all([
        Promise.all(postSnapshot.docs.flatMap((post) => [
          getDocs(collection(db, 'posts', post.id, 'comments')),
          getDocs(collection(db, 'posts', post.id, 'reactions')),
        ])),
        getDocs(collection(db, 'users', uid, 'savedPosts')),
      ])
      const username = normalizeUsername(profile?.username || '')
      const usernameRef = username ? doc(db, 'usernames', username) : null
      const usernameClaim = usernameRef ? await getDoc(usernameRef) : null
      const deleteRefs = [
        ...sent.docs.map((item) => item.ref),
        ...received.docs.map((item) => item.ref),
        ...connectionSnapshot.docs.map((item) => item.ref),
        ...receivedNotificationSnapshot.docs.map((item) => item.ref),
        ...sentNotificationSnapshot.docs.map((item) => item.ref),
        ...postChildren.flatMap((snapshot) => snapshot.docs.map((item) => item.ref)),
        ...savedPostSnapshot.docs.map((item) => item.ref),
        ...postSnapshot.docs.map((item) => item.ref),
        ...(usernameClaim?.exists() && usernameClaim.data().uid === uid ? [usernameRef] : []),
        doc(db, 'users', uid),
        doc(db, 'publicProfiles', uid),
      ]
      if (profile?.avatarUrl) {
        try {
          await deleteObject(ref(storage, `profilePictures/${uid}/avatar`))
        } catch (error) {
          if (error.code !== 'storage/object-not-found') throw error
        }
      }
      const postMediaPaths = postSnapshot.docs.flatMap((post) => post.data().attachments || [])
        .map((attachment) => attachment.path)
        .filter(Boolean)
      const mediaCleanup = await Promise.allSettled(postMediaPaths.map((path) => deleteObject(ref(storage, path))))
      const mediaCleanupError = mediaCleanup.find((result) => result.status === 'rejected'
        && result.reason?.code !== 'storage/object-not-found')
      if (mediaCleanupError) throw mediaCleanupError.reason
      for (let index = 0; index < deleteRefs.length; index += 450) {
        const batch = writeBatch(db)
        deleteRefs.slice(index, index + 450).forEach((item) => batch.delete(item))
        await batch.commit()
      }
      await deleteUser(auth.currentUser)
    } catch (error) {
      notify(error.message || 'Unable to delete your account. Please try again.', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="settings-content">
      <section className="account-panel security-panel">
        <span className="settings-icon"><LockKeyhole size={18} /></span><div><p className="eyebrow">ACCOUNT SECURITY</p><h3>Email verification</h3><p>{auth.currentUser?.emailVerified ? 'Your email address is verified.' : 'Your email is not verified yet. Check your inbox for the verification link.'}</p></div><span className={`verification-badge ${auth.currentUser?.emailVerified ? 'verified' : ''}`}>{auth.currentUser?.emailVerified ? 'Verified' : 'Unverified'}</span>
      </section>
      <section className="account-panel delete-panel">
        <div className="panel-heading"><div><p className="eyebrow danger-eyebrow">ACCOUNT OWNERSHIP</p><h3>Delete your account</h3></div><span className="delete-icon"><Trash2 size={17} /></span></div>
        <p>This permanently removes your profile, connection requests, and connections. This action can’t be undone.</p>
        <form className="delete-form" onSubmit={deleteAccount}>
          <label>Confirm your password<input autoComplete="current-password" onChange={(event) => setPassword(event.target.value)} required type="password" value={password} /></label>
          <label>Type <strong>DELETE</strong> to continue<input autoComplete="off" onChange={(event) => setConfirmation(event.target.value)} required value={confirmation} /></label>
          <button className="button button-danger" disabled={busy || confirmation !== 'DELETE'} type="submit">{busy ? <LoaderCircle className="spin" size={16} /> : <Trash2 size={15} />} Permanently delete account</button>
        </form>
      </section>
    </div>
  )
}

export default function AccountDashboard({ connections, notify, profile, requests }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedTab = TABS.some((tab) => tab.id === searchParams.get('tab')) ? searchParams.get('tab') : 'overview'
  const currentTab = selectedTab

  function changeTab(tab) {
    setSearchParams(tab === 'overview' ? {} : { tab })
  }

  const heading = TABS.find((tab) => tab.id === currentTab)?.label
  return (
    <div className="dashboard">
      <div className="dashboard-heading"><div><p className="eyebrow">YOUR SPACE</p><h1>{heading}</h1><p>Everything you need to build the connections that matter.</p></div><div className="dashboard-avatar"><ProfileAvatar profile={profile} /></div></div>
      <div className="dashboard-layout">
        <nav className="dashboard-nav" aria-label="Dashboard sections">
          <p className="sidebar-section-label">ACCOUNT</p>
          {TABS.map(({ id, label, icon: Icon }) => <button aria-current={currentTab === id ? 'page' : undefined} className={currentTab === id ? 'active' : ''} key={id} onClick={() => changeTab(id)} type="button"><Icon size={17} />{label}{id === 'requests' && requests.incoming.length > 0 && <span className="nav-count">{requests.incoming.length}</span>}</button>)}
          <div className="dashboard-nav-note"><ShieldCheck size={15} /><span>Your profile is {profile?.isPublic ? 'public' : 'hidden'}.</span></div>
        </nav>
        <div className="dashboard-panel">
          {currentTab === 'overview' && <Overview connections={connections} profile={profile} requests={requests} setTab={changeTab} />}
          {currentTab === 'profile' && <ProfileEditor notify={notify} profile={profile} />}
          {currentTab === 'connections' && <ConnectionsList connections={connections} notify={notify} />}
          {currentTab === 'requests' && <RequestList notify={notify} requests={requests} />}
          {currentTab === 'settings' && <AccountSettings notify={notify} profile={profile} />}
        </div>
      </div>
    </div>
  )
}
