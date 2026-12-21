import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowDownUp, ArrowRight, Bell, CalendarDays, Check, CheckCircle2, ChevronDown, ChevronRight, Clock3,
  Compass, Filter, Globe2, Heart, Image as ImageIcon, Leaf, LoaderCircle, LogOut, Mail, MapPin, MessageCircle, Phone, Plus, Search,
  ShieldCheck, Sparkles, UserRound, UsersRound, X,
} from 'lucide-react'
import { useAuth } from './context/auth'
import { firebaseSetupMessage } from './firebase/firebase'
import {
  fetchPublicProfiles, markNotificationsRead, sendConnectionRequest,
  subscribeToConnections, subscribeToNotifications, subscribeToRequests,
} from './lib/connections'
import { fetchPublicPostsForAuthor, getPostEngagementCounts } from './lib/posts'
import AccountDashboard from './components/AccountDashboard'
import AuthPage from './components/AuthPage'
import ProfileCard from './components/ProfileCard'
import PostFeed from './components/PostFeed'
import MembershipPage from './components/Membership'
import SuperadminDashboard from './components/SuperadminDashboard'
import SuperadminSignIn from './components/SuperadminSignIn'
import { fetchPaymentAccess } from './lib/payments'
import './App.css'
import './editorial.css'

const EMPTY_ACCOUNT_STATE = {
  uid: null,
  requests: { incoming: [], outgoing: [] },
  connections: [],
  notifications: [],
}
const JOIN_WINDOWS_DAYS = {
  recent: 2,
  week: 7,
  month: 30,
  threeMonths: 90,
  sixMonths: 180,
  year: 365,
  fiveYears: 1825,
}

function profileLoadErrorMessage(error) {
  if (error.code === 'permission-denied') {
    return 'Firestore rules denied public profile reads. Deploy the provided firestore.rules file.'
  }
  if (error.message?.includes('Firestore did not respond')) return error.message
  return 'We couldn’t load the community right now. Please try again.'
}

function Toast({ toast, dismiss }) {
  if (!toast) return null
  return (
    <div className={`toast ${toast.type === 'error' ? 'toast-error' : ''} ${toast.type === 'online' ? 'toast-online' : ''} ${toast.type === 'offline' ? 'toast-offline' : ''}`} role="status">
      {toast.type === 'error' || toast.type === 'offline' ? <X size={16} /> : <Check size={16} />}
      <span>{toast.message}</span>
      <button aria-label="Dismiss notification" onClick={dismiss} type="button"><X size={15} /></button>
    </div>
  )
}

function Avatar({ profile, size = '' }) {
  const initials = profile?.fullName?.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'PC'
  return (
    <span className={`avatar ${size}`}>
      {profile?.avatarUrl ? <img alt="" src={profile.avatarUrl} /> : <span>{initials}</span>}
    </span>
  )
}

function Header({ isSuperadmin, onAuthOpen, onNotificationsOpen, onMobileSearch, onSearchFocus, onSearchChange, searchValue, notify, unreadCount }) {
  const { user, profile, logout } = useAuth()
  const navigate = useNavigate()
  const searchInput = useRef(null)
  const logoutCancelButton = useRef(null)
  const logoutTriggerButton = useRef(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false)
  const [logoutBusy, setLogoutBusy] = useState(false)

  useEffect(() => {
    function handleSearchShortcut(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchInput.current?.focus()
      }
    }
    window.addEventListener('keydown', handleSearchShortcut)
    return () => window.removeEventListener('keydown', handleSearchShortcut)
  }, [])

  useEffect(() => {
    if (!logoutConfirmOpen) return undefined
    logoutCancelButton.current?.focus()
    function handleEscape(event) {
      if (event.key === 'Escape' && !logoutBusy) cancelLogout()
    }
    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [logoutConfirmOpen, logoutBusy])

  function cancelLogout() {
    setLogoutConfirmOpen(false)
    logoutTriggerButton.current?.focus()
  }

  async function confirmLogout() {
    if (logoutBusy) return
    setLogoutBusy(true)
    try {
      await logout()
      notify('You have been signed out.')
      navigate('/')
      setMenuOpen(false)
      setLogoutConfirmOpen(false)
    } catch (error) {
      notify(error.message || 'Unable to sign out.', 'error')
      setLogoutConfirmOpen(false)
    } finally {
      setLogoutBusy(false)
    }
  }

  function askToLogout() {
    setMenuOpen(false)
    setLogoutConfirmOpen(true)
  }

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link aria-label="People Connect home" className="brand" to="/">
          <span className="brand-mark"><Leaf size={18} strokeWidth={2.2} /></span>
          <span>people<span className="brand-accent">connect</span></span>
        </Link>
        <label className="topbar-search">
          <Search size={16} />
          <input
            aria-label="Search people"
            onChange={(event) => onSearchChange(event.target.value)}
            onFocus={onSearchFocus}
            placeholder="Search people and interests"
            ref={searchInput}
            value={searchValue}
          />
          {searchValue && <button aria-label="Clear search" onClick={() => onSearchChange('')} type="button"><X size={14} /></button>}
          <kbd>Ctrl K</kbd>
        </label>
        <nav className="topbar-actions" aria-label="Main navigation">
          <button aria-label="Search people" className="icon-button mobile-search-trigger" onClick={onMobileSearch} type="button"><Search size={18} /></button>
          <Link className="nav-explore" to="/"><Compass size={18} /><span>Explore</span></Link>
          {user ? (
            <>
              <button className="icon-button notification-button" onClick={onNotificationsOpen} type="button" aria-label={`${unreadCount} unread notifications`}>
                <Bell size={18} />
                {unreadCount > 0 && <span className="notification-dot">{unreadCount}</span>}
              </button>
              <button className="account-menu-trigger" onClick={() => setMenuOpen(!menuOpen)} ref={logoutTriggerButton} type="button" aria-expanded={menuOpen}>
                <Avatar profile={profile || user} />
                <ChevronDown size={15} />
              </button>
              {menuOpen && (
                <div className="account-menu">
                  <div className="account-menu-person"><Avatar profile={profile || user} /><span><b>{profile?.fullName || user.displayName || 'Your account'}</b><small>@{profile?.username || 'member'}</small></span></div>
                  <Link onClick={() => setMenuOpen(false)} to="/account"><UsersRound size={16} /> Your dashboard</Link>
                  <Link onClick={() => setMenuOpen(false)} to="/membership"><ShieldCheck size={16} /> Membership</Link>
                  {isSuperadmin && <Link onClick={() => setMenuOpen(false)} to="/superadmin/dashboard"><ShieldCheck size={16} /> Superadmin dashboard</Link>}
                  <Link onClick={() => setMenuOpen(false)} to="/account?tab=settings"><ShieldCheck size={16} /> Account settings</Link>
                  <button onClick={askToLogout} type="button"><LogOut size={16} /> Sign out</button>
                </div>
              )}
            </>
          ) : (
            <>
              <button className="button header-signin" onClick={() => onAuthOpen('login')} type="button">Sign in</button>
              <button className="button button-primary header-signup" onClick={() => onAuthOpen('register')} type="button">Join</button>
            </>
          )}
        </nav>
      </div>
      {logoutConfirmOpen && (
        <div className="logout-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !logoutBusy) cancelLogout() }}>
          <section aria-describedby="logout-dialog-description" aria-labelledby="logout-dialog-title" aria-modal="true" className="logout-dialog" role="dialog">
            <span className="logout-dialog-icon"><LogOut size={20} /></span>
            <h2 id="logout-dialog-title">Log out of People Connect?</h2>
            <p id="logout-dialog-description">You can sign back in any time to continue building your connections.</p>
            <div className="logout-dialog-actions">
              <button className="button button-outline" disabled={logoutBusy} onClick={cancelLogout} ref={logoutCancelButton} type="button">Cancel</button>
              <button className="button button-primary" disabled={logoutBusy} onClick={confirmLogout} type="button">{logoutBusy ? <LoaderCircle className="spin" size={16} /> : <LogOut size={16} />} Log out</button>
            </div>
          </section>
        </div>
      )}
    </header>
  )
}

function Sidebar({ profile, user, onAuthOpen }) {
  const navigate = useNavigate()
  const completeCount = profile
    ? ['fullName', 'username', 'bio', 'location', 'interests', 'availability'].filter((key) => {
        const value = profile[key]
        return Array.isArray(value) ? value.length > 0 : Boolean(value)
      }).length
    : 0
  return (
    <aside className="left-sidebar">
      {user ? (
        <section className="sidebar-card mini-profile">
          <div className="mini-cover" />
          <Avatar profile={profile || user} size="avatar-medium" />
          <h3>{profile?.fullName || user.displayName || 'Welcome'}</h3>
          <p>@{profile?.username || 'your-username'}</p>
          <div className="mini-divider" />
          <div className="mini-stat"><span>Profile completion</span><strong>{Math.round((completeCount / 6) * 100)}%</strong></div>
          <div className="progress-track"><span style={{ width: `${(completeCount / 6) * 100}%` }} /></div>
          <button className="sidebar-link" onClick={() => navigate('/account?tab=profile')} type="button">Complete your profile <ChevronRight size={15} /></button>
          <div className="visibility-line"><i className={profile?.isPublic ? 'visibility-on' : ''} />{profile?.isPublic ? 'Visible to everyone' : 'Profile hidden'}</div>
        </section>
      ) : (
        <section className="sidebar-card join-card">
          <div className="join-icon"><Sparkles size={18} /></div>
          <p className="eyebrow">YOUR PEOPLE ARE HERE</p>
          <h3>Good things happen when we connect.</h3>
          <p>Make a profile and find your corner of the community.</p>
          <button className="button button-primary full-button" onClick={() => onAuthOpen('register')} type="button">Join the community <ArrowRight size={15} /></button>
        </section>
      )}
      <section className="sidebar-nav">
        <p className="sidebar-section-label">YOUR SPACE</p>
        <button className="sidebar-nav-item active" onClick={() => navigate('/')} type="button"><Compass size={17} /> Discover people</button>
        {user ? (
          <>
            <button className="sidebar-nav-item" onClick={() => navigate('/account?tab=connections')} type="button"><UsersRound size={17} /> My connections</button>
            <button className="sidebar-nav-item" onClick={() => navigate('/account?tab=requests')} type="button"><Bell size={17} /> Requests</button>
            <button className="sidebar-nav-item" onClick={() => navigate('/account?tab=profile')} type="button"><UserRound size={17} /> My profile</button>
          </>
        ) : (
          <button className="sidebar-nav-item" onClick={() => onAuthOpen('login')} type="button"><UsersRound size={17} /> My connections</button>
        )}
      </section>
      <div className="sidebar-footer"><ShieldCheck size={15} /><span>Your privacy comes first.</span></div>
    </aside>
  )
}

function PortfolioPost({ post, onImageOpen }) {
  const [counts, setCounts] = useState(null)
  const attachments = Array.isArray(post.attachments) ? post.attachments.slice(0, 4) : []

  useEffect(() => {
    let active = true
    getPostEngagementCounts(post.id)
      .then((nextCounts) => { if (active) setCounts(nextCounts) })
      .catch(() => { if (active) setCounts(null) })
    return () => { active = false }
  }, [post.id])

  return (
    <article className="portfolio-post">
      {attachments.length > 0 && <div className={`portfolio-post-media media-count-${Math.min(4, attachments.length)}`}>
        {attachments.map((attachment, index) => attachment.type === 'video'
          ? <video controls key={attachment.path || attachment.url} preload="metadata" src={attachment.url} />
          : <button aria-label={`View portfolio photo ${index + 1}`} key={attachment.path || attachment.url} onClick={() => onImageOpen(attachment)} type="button"><img alt={attachment.name || `Portfolio photo ${index + 1}`} loading="lazy" src={attachment.url} /></button>)}
      </div>}
      {post.content && <p>{post.content}</p>}
      <footer><span>{post.createdAt?.toDate?.() ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(post.createdAt.toDate()) : 'Recently shared'}</span><span><Heart size={13} /> {counts?.reactions ?? '—'}</span><span><MessageCircle size={13} /> {counts?.comments ?? '—'}</span></footer>
    </article>
  )
}

function ProfileDetail({ profile, onClose, onConnect, status }) {
  const [portfolioPosts, setPortfolioPosts] = useState([])
  const [portfolioLoading, setPortfolioLoading] = useState(true)
  const [portfolioError, setPortfolioError] = useState(false)
  const [previewMedia, setPreviewMedia] = useState(null)
  const initials = profile?.fullName?.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?'

  useEffect(() => {
    if (!profile?.uid) return undefined
    let active = true
    setPortfolioLoading(true)
    setPortfolioError(false)
    fetchPublicPostsForAuthor(profile.uid)
      .then((nextPosts) => { if (active) setPortfolioPosts(nextPosts) })
      .catch(() => { if (active) setPortfolioError(true) })
      .finally(() => { if (active) setPortfolioLoading(false) })
    return () => { active = false }
  }, [profile?.uid])

  if (!profile) return null
  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="detail-modal" role="dialog" aria-modal="true" aria-labelledby="detail-name">
        <button className="icon-button modal-close" onClick={onClose} type="button" aria-label="Close profile"><X size={19} /></button>
        <div className="detail-cover">
          {profile.avatarUrl && <img alt="" aria-hidden="true" className="detail-cover-photo" loading="lazy" src={profile.avatarUrl} />}
        </div>
        <div className="detail-body">
          <div className="avatar avatar-detail">{profile.avatarUrl ? <img alt="" src={profile.avatarUrl} /> : <span>{initials}</span>}</div>
          <h2 id="detail-name">{profile.fullName}</h2><p className="username">@{profile.username}</p>
          {profile.bio && <p className="detail-bio">{profile.bio}</p>}
          {(profile.profession || profile.skills?.length > 0) && (
            <section className="detail-account-info">
              {profile.profession && <strong>{profile.profession}</strong>}
              {!!profile.skills?.length && <p><b>Skills</b> {profile.skills.join(', ')}</p>}
            </section>
          )}
          <div className="detail-facts">
            {profile.location && <span><MapPin size={16} />{profile.location}</span>}
            {profile.phone && <a href={`tel:${profile.phone}`}><span><Phone size={16} />{profile.phone}</span></a>}
            {profile.email && <a href={`mailto:${profile.email}`}><span><Mail size={16} />{profile.email}</span></a>}
            {profile.availability && <span><Clock3 size={16} />{profile.availability}{profile.preferredTime ? ` · ${profile.preferredTime}` : ''}</span>}
          </div>
          <section aria-label="Published posts and portfolio" className="profile-portfolio">
            <div className="profile-portfolio-heading"><span><ImageIcon size={16} /> Latest work</span><small>{portfolioPosts.length} posts</small></div>
            {portfolioLoading ? <p className="portfolio-state">Loading published posts…</p>
              : portfolioError ? <p className="portfolio-state">Published posts are unavailable right now.</p>
                : portfolioPosts.length ? <div className="profile-portfolio-list">{portfolioPosts.map((post) => <PortfolioPost key={post.id} onImageOpen={setPreviewMedia} post={post} />)}</div>
                  : <p className="portfolio-state">No public posts yet.</p>}
          </section>
          {!!profile.interests?.length && <div className="interest-list detail-interests">{profile.interests.map((interest) => <span className="interest-chip" key={interest}>{interest}</span>)}</div>}
          <button className="button button-primary detail-connect" disabled={status === 'pending' || status === 'connected'} onClick={() => onConnect(profile)} type="button">
            {status === 'connected' ? 'You’re connected' : status === 'pending' ? 'Request sent' : status === 'received' ? 'View connection request' : <><UsersRound size={16} /> Send a connection request</>}
          </button>
        </div>
      </section>
      {previewMedia && <div aria-label="Portfolio photo preview" aria-modal="true" className="media-lightbox profile-portfolio-lightbox" onClick={() => setPreviewMedia(null)} role="dialog">
        <button aria-label="Close photo preview" className="media-lightbox-close" onClick={() => setPreviewMedia(null)} type="button"><X size={22} /></button>
        <img alt={previewMedia.name || 'Portfolio photo'} onClick={(event) => event.stopPropagation()} src={previewMedia.url} />
      </div>}
    </div>
  )
}

function Discover({ configured, user, profile, requests, connections, onAuthOpen, notify, search, onSearchChange, searchInputRef }) {
  const navigate = useNavigate()
  const [profiles, setProfiles] = useState([])
  const [cursor, setCursor] = useState(null)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [searchingProfiles, setSearchingProfiles] = useState(false)
  const [allProfilesLoaded, setAllProfilesLoaded] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [location, setLocation] = useState('')
  const [interest, setInterest] = useState('')
  const [availabilityOnly, setAvailabilityOnly] = useState(false)
  const [joinedWithin, setJoinedWithin] = useState('all')
  const [now, setNow] = useState(() => Date.now())
  const [selectedProfile, setSelectedProfile] = useState(null)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const loadFirstPage = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try {
      const page = await fetchPublicProfiles()
      setProfiles(page.profiles)
      setCursor(page.cursor)
      setHasMore(page.hasMore)
    } catch (error) {
      console.error('Unable to fetch public profiles.', error)
      setLoadError(profileLoadErrorMessage(error))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!configured) return undefined
    let active = true
    fetchPublicProfiles()
      .then((page) => {
        if (!active) return
        setProfiles(page.profiles)
        setCursor(page.cursor)
        setHasMore(page.hasMore)
      })
      .catch((error) => {
        console.error('Unable to fetch public profiles.', error)
        if (active) setLoadError(profileLoadErrorMessage(error))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [configured])

  const hasSearchTerm = search.trim().length > 0
  useEffect(() => {
    if (!hasSearchTerm || loading || allProfilesLoaded || !hasMore || !cursor) return undefined

    let active = true
    async function loadProfilesForSearch() {
      setSearchingProfiles(true)
      let nextCursor = cursor
      let nextHasMore = hasMore
      const additionalProfiles = []

      try {
        while (active && nextHasMore) {
          const page = await fetchPublicProfiles(nextCursor)
          additionalProfiles.push(...page.profiles)
          nextCursor = page.cursor
          nextHasMore = page.hasMore
        }
        if (!active) return

        setProfiles((current) => [
          ...current,
          ...additionalProfiles.filter((next) => !current.some((person) => person.uid === next.uid)),
        ])
        setCursor(nextCursor)
        setHasMore(nextHasMore)
        setAllProfilesLoaded(true)
      } catch (error) {
        if (active) notify(error.message || 'Unable to search all profiles.', 'error')
      } finally {
        if (active) setSearchingProfiles(false)
      }
    }

    loadProfilesForSearch()
    return () => { active = false }
  }, [hasSearchTerm, loading, allProfilesLoaded, cursor, hasMore, notify])

  const filteredProfiles = useMemo(() => {
    const term = search.trim().toLowerCase()
    const place = location.trim().toLowerCase()
    const topic = interest.trim().toLowerCase()
    return profiles.filter((person) => {
      if (user?.uid === person.uid) return false
      const searchable = `${person.fullName || ''} ${person.username || ''} ${person.bio || ''} ${person.profession || ''} ${(person.skills || []).join(' ')} ${(person.interests || []).join(' ')}`.toLowerCase()
      if (term && !searchable.includes(term)) return false
      if (place && !(person.location || '').toLowerCase().includes(place)) return false
      if (topic && !(person.interests || []).some((tag) => tag.toLowerCase().includes(topic))) return false
      if (availabilityOnly && !person.availability && !person.preferredDays?.length && !person.preferredTime) return false
      if (joinedWithin !== 'all') {
        const joinedAt = person.createdAt?.toMillis?.() ?? new Date(person.createdAt).getTime()
        if (!Number.isFinite(joinedAt) || joinedAt > now || now - joinedAt > JOIN_WINDOWS_DAYS[joinedWithin] * 24 * 60 * 60 * 1000) return false
      }
      return true
    })
  }, [profiles, search, location, interest, availabilityOnly, joinedWithin, now, user?.uid])

  function getStatus(personId) {
    if (connections.some((connection) => connection.participants.includes(personId))) return 'connected'
    if (requests.outgoing.some((request) => request.recipientId === personId)) return 'pending'
    if (requests.incoming.some((request) => request.senderId === personId)) return 'received'
    return ''
  }

  async function connect(person) {
    if (!user) {
      onAuthOpen('register')
      return
    }
    if (getStatus(person.uid) === 'received') {
      navigate('/account?tab=requests')
      return
    }
    try {
      await sendConnectionRequest(user.uid, person.uid)
      notify(`Connection request sent to ${person.fullName}.`)
    } catch (error) {
      notify(error.message || 'Unable to send the connection request.', 'error')
    }
  }

  async function loadMore() {
    if (!cursor || loadingMore) return
    setLoadingMore(true)
    try {
      const page = await fetchPublicProfiles(cursor)
      setProfiles((current) => [...current, ...page.profiles.filter((next) => !current.some((person) => person.uid === next.uid))])
      setCursor(page.cursor)
      setHasMore(page.hasMore)
    } catch (error) {
      notify(error.message || 'Unable to load more profiles.', 'error')
    } finally {
      setLoadingMore(false)
    }
  }

  function exploreCommunity() {
    if (!user) {
      onAuthOpen('register')
      return
    }
    document.getElementById('community-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <>
      <section className="discover-heading">
        <div className="heading-copy">
          <span className="eyebrow"><span className="eyebrow-dot" /> A COMMUNITY OF GOOD PEOPLE</span>
          <h1>Make room for<br /><em>better connections.</em></h1>
          <p>Meet people who share your curiosity, your values, and your appetite for what’s next.</p>
          <div className="heading-actions">
            <button className="button heading-cta" onClick={exploreCommunity} type="button">{user ? 'Explore the community' : 'Join the community'} <ArrowRight size={16} /></button>
            <span><ShieldCheck size={15} /> Make meaningful connections at your pace</span>
          </div>
        </div>
        <div className="heading-art" aria-hidden="true">
          <div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" />
          <div className="art-leaf"><Leaf size={58} strokeWidth={1.3} /></div>
          <span className="art-spark art-spark-one">✳</span><span className="art-spark art-spark-two">✦</span>
        </div>
      </section>
      <section className="discovery-tools" aria-label="Search and filter people">
        <label className="search-field">
          <Search size={19} />
          <input aria-label="Search people" onChange={(event) => onSearchChange(event.target.value)} placeholder="Search by name, interest, or keyword..." ref={searchInputRef} value={search} />
          {search && <button aria-label="Clear search" onClick={() => onSearchChange('')} type="button"><X size={16} /></button>}
        </label>
        <div className="filter-row">
          <label className="filter-field"><MapPin size={16} /><input aria-label="Filter by location" onChange={(event) => setLocation(event.target.value)} placeholder="Anywhere" value={location} /></label>
          <label className="filter-field"><Sparkles size={15} /><input aria-label="Filter by interest" onChange={(event) => setInterest(event.target.value)} placeholder="Any interest" value={interest} /></label>
          <button className={`filter-pill ${availabilityOnly ? 'filter-active' : ''}`} onClick={() => setAvailabilityOnly(!availabilityOnly)} type="button"><Filter size={15} /> Available <span className="filter-checkbox">{availabilityOnly && <Check size={11} />}</span></button>
          <label className="filter-field joined-filter"><CalendarDays size={15} /><select aria-label="Filter by join date" onChange={(event) => setJoinedWithin(event.target.value)} value={joinedWithin}>
            <option value="all">All profiles</option>
            <option value="recent">Recently joined</option>
            <option value="week">Within a week</option>
            <option value="month">Within a month</option>
            <option value="threeMonths">Within 3 months</option>
            <option value="sixMonths">Within 6 months</option>
            <option value="year">Within 1 year</option>
            <option value="fiveYears">Within 5 years</option>
          </select></label>
        </div>
      </section>
      <section className="community-section" id="community-section">
        <div className="section-heading">
          <div><p className="eyebrow">YOUR COMMUNITY</p><h2>People to know <span>{profiles.length ? profiles.length : ''}</span></h2></div>
          <span className="sort-menu"><ArrowDownUp size={15} /> Newest first <ChevronDown size={14} /></span>
        </div>
        {!configured ? (
          <div className="state-card"><div className="state-icon"><Globe2 size={21} /></div><h3>Firebase setup needed</h3><p>{firebaseSetupMessage}</p></div>
        ) : loadError ? (
          <div className="state-card"><div className="state-icon"><Globe2 size={21} /></div><h3>Something got in the way</h3><p>{loadError}</p><button className="button button-outline" onClick={loadFirstPage} type="button">Try again</button></div>
        ) : loading || searchingProfiles ? (
          <div className="loading-state"><LoaderCircle className="spin" size={25} /><span>{searchingProfiles ? 'Searching all profiles…' : 'Finding your community…'}</span></div>
        ) : filteredProfiles.length ? (
          <>
            <div className="profile-grid">
              {filteredProfiles.map((person) =>               <ProfileCard key={person.uid} now={now} onConnect={connect} onOpen={setSelectedProfile} profile={person} status={getStatus(person.uid)} />)}
            </div>
            {hasMore && <div className="load-more-wrap"><button className="button button-outline" disabled={loadingMore} onClick={loadMore} type="button">{loadingMore ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />} Load more people</button></div>}
          </>
        ) : (
          <div className="state-card">
            <div className="state-icon"><UsersRound size={21} /></div>
            <h3>{profiles.length ? 'No people match those filters' : 'You’re early. That’s a good thing.'}</h3>
            <p>{profiles.length ? 'Try another name, place, or interest—or clear your filters.' : 'The community is just getting started. Create a profile and be one of the first to say hello.'}</p>
            {profiles.length ? <button className="button button-outline" onClick={() => { onSearchChange(''); setLocation(''); setInterest(''); setAvailabilityOnly(false); setJoinedWithin('all') }} type="button">Clear filters</button> : <button className="button button-primary" onClick={() => onAuthOpen('register')} type="button">Create your profile <ArrowRight size={15} /></button>}
            {profiles.length > 0 && hasMore && <button className="button button-outline empty-load-more" disabled={loadingMore} onClick={loadMore} type="button">{loadingMore ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />} Load more people</button>}
          </div>
        )}
      </section>
      <PostFeed configured={configured} notify={notify} profile={profile} user={user} />
      {selectedProfile && <ProfileDetail onClose={() => setSelectedProfile(null)} onConnect={connect} profile={selectedProfile} status={getStatus(selectedProfile.uid)} />}
    </>
  )
}

function RightSidebar() {
  return (
    <aside className="right-sidebar">
      <section className="sidebar-card privacy-card">
        <div className="privacy-icon"><ShieldCheck size={18} /></div>
        <p className="eyebrow">DESIGNED WITH CARE</p>
        <h3>Your boundaries,<br />your connections.</h3>
        <p>Choose what you share. Your phone number and availability stay private until you say otherwise.</p>
        <div className="privacy-link"><ShieldCheck size={15} /> Privacy is always in your hands</div>
      </section>
      <section className="sidebar-card invite-card">
        <div className="invite-top"><span className="invite-icon"><UsersRound size={17} /></span><span className="eyebrow">GROW TOGETHER</span></div>
        <h3>Know someone who belongs here?</h3>
        <p>Great communities are made one good introduction at a time.</p>
        <a className="invite-button" href={window.location.origin} rel="noreferrer" target="_blank">Invite a friend <ArrowRight size={14} /></a>
      </section>
      <footer className="site-footer"><span>© {COPYRIGHT_YEAR} People Connect</span><span>Made for meaningful connections</span></footer>
    </aside>
  )
}

function VerificationPage({ email, notify, onCheck, onLogout, onResend }) {
  const navigate = useNavigate()
  const [checking, setChecking] = useState(false)
  const [sending, setSending] = useState(false)

  async function checkVerification() {
    setChecking(true)
    try {
      if (await onCheck()) {
        notify('Your email is verified. Welcome to People Connect.')
        navigate('/account')
      } else {
        notify('Your email is not verified yet. Open the link in your inbox, then try again.', 'error')
      }
    } catch (error) {
      notify(error.message || 'Unable to check email verification.', 'error')
    } finally {
      setChecking(false)
    }
  }

  async function resend() {
    setSending(true)
    try {
      await onResend()
      notify('A new verification link has been sent.')
    } catch (error) {
      notify(error.message || 'Unable to resend the verification email.', 'error')
    } finally {
      setSending(false)
    }
  }

  async function logout() {
    try {
      await onLogout()
      navigate('/login')
    } catch (error) {
      notify(error.message || 'Unable to sign out.', 'error')
    }
  }

  return (
    <main className="verification-page">
      <section className="verification-card">
        <span className="verification-icon"><Mail size={24} /></span>
        <p className="eyebrow">ONE LAST STEP</p>
        <h1>Verify your email</h1>
        <p className="verification-copy">We sent a confirmation link to <strong>{email || 'your email address'}</strong>. After verification, a Superadmin must approve your account before membership access.</p>
        <button className="button button-primary verification-action" disabled={checking} onClick={checkVerification} type="button">
          {checking ? <LoaderCircle className="spin" size={16} /> : <CheckCircle2 size={16} />} I’ve verified my email
        </button>
        <button className="button button-outline verification-action" disabled={sending} onClick={resend} type="button">
          {sending ? <LoaderCircle className="spin" size={16} /> : <Mail size={16} />} Resend verification email
        </button>
        <button className="text-button verification-signout" onClick={logout} type="button"><LogOut size={15} /> Sign out</button>
      </section>
    </main>
  )
}

function AccountApprovalPage({ status, reason, onLogout }) {
  const content = {
    pending: ['Account review pending', 'Your email is verified. A Superadmin must approve your account before you can request membership or use member features.'],
    rejected: ['Account not approved', reason || 'Your account request was rejected. Contact People Connect support if you need more information.'],
    suspended: ['Account suspended', reason || 'Your account is currently suspended. Contact People Connect support for assistance.'],
  }[status] || ['Account review', 'Your account status is being checked.']
  return (
    <main className="verification-page">
      <section className="verification-card">
        <span className="verification-icon"><ShieldCheck size={24} /></span>
        <p className="eyebrow">ACCOUNT APPROVAL</p>
        <h1>{content[0]}</h1>
        <p className="verification-copy">{content[1]}</p>
        <button className="button button-outline verification-action" onClick={onLogout} type="button"><LogOut size={15} /> Sign out</button>
      </section>
    </main>
  )
}

const COPYRIGHT_YEAR = new Date().getFullYear()

function AppLayout() {
  const {
    user, profile, emailVerified, registrationPending, loading, configured, login, register, resetPassword,
    refreshAuthUser, resendVerification, logout,
  } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const discoverySearchInput = useRef(null)
  const focusSearchAfterNavigation = useRef(false)
  const [searchValue, setSearchValue] = useState('')
  const [toast, setToast] = useState(null)
  const [accountData, setAccountData] = useState(EMPTY_ACCOUNT_STATE)
  const [paymentAccessState, setPaymentAccessState] = useState({ uid: null, access: null, error: '' })
  const hasCurrentPaymentAccess = paymentAccessState.uid === user?.uid
  const paymentAccess = hasCurrentPaymentAccess ? paymentAccessState.access : null
  const paymentAccessLoading = Boolean(user && emailVerified && !hasCurrentPaymentAccess)
  const paymentAccessError = hasCurrentPaymentAccess ? paymentAccessState.error : ''
  const previousNotifications = useRef({ uid: null, ids: new Set() })
  const toastTimer = useRef(null)
  const notify = useCallback((message, type = 'success', duration = 4000) => {
    setToast({ message, type })
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), duration)
  }, [])

  useEffect(() => {
    let wasOnline = navigator.onLine
    if (!wasOnline) notify('You’re offline. Check your connection.', 'offline')

    function handleOffline() {
      wasOnline = false
      notify('You’re offline. Check your connection.', 'offline')
    }

    function handleOnline() {
      if (!wasOnline) notify('You’re online again.', 'online', 3000)
      wasOnline = true
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible' && navigator.onLine) handleOnline()
    }

    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('online', handleOnline)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.clearTimeout(toastTimer.current)
    }
  }, [notify])

  const showAuth = useCallback((mode = 'login') => {
    navigate(mode === 'register' ? '/signup' : '/login')
  }, [navigate])

  const focusDiscoverySearch = useCallback(() => {
    if (location.pathname !== '/') navigate('/')
  }, [location.pathname, navigate])

  const focusMobileDiscoverySearch = useCallback(() => {
    if (location.pathname !== '/') {
      focusSearchAfterNavigation.current = true
      navigate('/')
      return
    }
    discoverySearchInput.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    discoverySearchInput.current?.focus()
  }, [location.pathname, navigate])

  useEffect(() => {
    if (location.pathname !== '/' || !focusSearchAfterNavigation.current) return
    focusSearchAfterNavigation.current = false
    discoverySearchInput.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    discoverySearchInput.current?.focus()
  }, [location.pathname])

  const updateDiscoverySearch = useCallback((value) => {
    setSearchValue(value)
    if (location.pathname !== '/') navigate('/')
  }, [location.pathname, navigate])

  const refreshPaymentAccess = useCallback(async () => {
    if (!user || !emailVerified) return null
    try {
      const result = await fetchPaymentAccess()
      setPaymentAccessState({ uid: user.uid, access: result, error: '' })
      return result
    } catch (error) {
      setPaymentAccessState((current) => ({
        uid: user.uid,
        access: current.uid === user.uid ? current.access : null,
        error: error.message || 'Unable to verify membership access.',
      }))
      return null
    }
  }, [user, emailVerified])

  useEffect(() => {
    if (!user || !emailVerified) return undefined
    let active = true
    fetchPaymentAccess().then((result) => {
      if (active) setPaymentAccessState({ uid: user.uid, access: result, error: '' })
    }).catch((error) => {
      if (active) {
        setPaymentAccessState({
          uid: user.uid,
          access: null,
          error: error.message || 'Unable to verify membership access.',
        })
      }
    })
    return () => { active = false }
  }, [user, emailVerified])

  useEffect(() => {
    if (!user || !emailVerified) return undefined
    const refresh = () => {
      if (document.visibilityState === 'visible') refreshPaymentAccess()
    }
    const timer = window.setInterval(refresh, 60_000)
    window.addEventListener('focus', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [user, emailVerified, refreshPaymentAccess])

  useEffect(() => {
    if (!user || !emailVerified) {
      return undefined
    }
    const unsubscribe = subscribeToRequests(user.uid, (next) => {
      setAccountData((current) => ({
        ...(current.uid === user.uid ? current : EMPTY_ACCOUNT_STATE),
        uid: user.uid,
        requests: next,
      }))
    }, (error) => notify(error.message || 'Unable to load connection requests.', 'error'))
    const unsubscribeConnections = subscribeToConnections(user.uid, (next) => {
      setAccountData((current) => ({
        ...(current.uid === user.uid ? current : EMPTY_ACCOUNT_STATE),
        uid: user.uid,
        connections: next,
      }))
    }, (error) => notify(error.message || 'Unable to load your connections.', 'error'))
    const unsubscribeNotifications = subscribeToNotifications(user.uid, (next) => {
      const previous = previousNotifications.current
      const newNotifications = previous.uid === user.uid
        ? next.filter((item) => !previous.ids.has(item.id) && !item.isRead)
        : []
      newNotifications.forEach((item) => {
        notify(item.type === 'request_accepted' ? 'Your connection request was accepted.' : 'You received a new connection request.')
      })
      previousNotifications.current = { uid: user.uid, ids: new Set(next.map((item) => item.id)) }
      setAccountData((current) => ({
        ...(current.uid === user.uid ? current : EMPTY_ACCOUNT_STATE),
        uid: user.uid,
        notifications: next,
      }))
    }, (error) => notify(error.message || 'Unable to load notifications.', 'error'))
    return () => {
      unsubscribe()
      unsubscribeConnections()
      unsubscribeNotifications()
    }
  }, [user, emailVerified, notify])

  const currentAccountData = accountData.uid === user?.uid ? accountData : EMPTY_ACCOUNT_STATE
  const { requests, connections, notifications } = currentAccountData

  async function openNotifications() {
    try {
      await markNotificationsRead(notifications)
      navigate('/account?tab=requests')
    } catch (error) {
      notify(error.message || 'Unable to update notifications.', 'error')
    }
  }

  async function submitAuth(mode, values) {
    if (mode === 'register') return register(values)
    if (mode === 'forgot') return resetPassword(values.email)
    return login(values.email, values.password)
  }

  if (loading || registrationPending) {
    return <main className="app-loading"><LoaderCircle className="spin" size={28} /><span>Getting things ready…</span></main>
  }

  const authPageMode = {
    '/login': 'login',
    '/signup': 'register',
    '/forgot-password': 'forgot',
  }[location.pathname]
  if (user && !emailVerified && !registrationPending) {
    return (
      <div className="app-shell min-h-screen">
        <VerificationPage
          email={user.email}
          notify={notify}
          onCheck={refreshAuthUser}
          onLogout={logout}
          onResend={resendVerification}
        />
        <Toast dismiss={() => setToast(null)} toast={toast} />
      </div>
    )
  }
  if (location.pathname === '/verify-email' && !user) return <Navigate replace to="/login" />
  if (location.pathname === '/verify-email' && user && emailVerified) return <Navigate replace to={paymentAccess?.subscription?.status === 'active' || paymentAccess?.isAdmin ? '/account' : '/membership'} />
  if (authPageMode && user && emailVerified) return <Navigate replace to={paymentAccess?.subscription?.status === 'active' || paymentAccess?.isAdmin ? '/account' : '/membership'} />
  if (authPageMode) {
    return (
      <div className="app-shell min-h-screen">
        <AuthPage configured={configured} mode={authPageMode} notify={notify} onSubmit={submitAuth} />
        <Toast dismiss={() => setToast(null)} toast={toast} />
      </div>
    )
  }

  const isSuperadminPath = location.pathname === '/superadmin/sign-in' || location.pathname === '/superadmin/dashboard'
  if (isSuperadminPath && !user) {
    return location.pathname === '/superadmin/dashboard'
      ? <Navigate replace to="/superadmin/sign-in" />
      : <SuperadminSignIn configured={configured} login={login} logout={logout} notify={notify} user={user} />
  }
  if (isSuperadminPath && user && emailVerified && (paymentAccessLoading || !paymentAccess && !paymentAccessError)) {
    return <main className="app-loading"><LoaderCircle className="spin" size={28} /><span>Verifying Superadmin access…</span></main>
  }
  if (location.pathname === '/superadmin/sign-in' && paymentAccess?.isAdmin) {
    return <Navigate replace to="/superadmin/dashboard" />
  }
  if (location.pathname === '/superadmin/dashboard') {
    if (!paymentAccess?.isAdmin) {
      return <SuperadminSignIn configured={configured} login={login} logout={logout} notify={notify} user={user} />
    }
    return <SuperadminDashboard notify={notify} onLogout={logout} />
  }
  if (location.pathname === '/superadmin/sign-in') {
    return <SuperadminSignIn configured={configured} login={login} logout={logout} notify={notify} user={user} />
  }

  const accountStatus = paymentAccess?.accountStatus || profile?.accountStatus
  if (user && emailVerified && !paymentAccess?.isAdmin && ['pending', 'rejected', 'suspended'].includes(accountStatus)) {
    return <AccountApprovalPage onLogout={logout} reason={paymentAccess?.accountDecisionReason || profile?.accountDecisionReason} status={accountStatus} />
  }

  if (user && emailVerified && (paymentAccessLoading || !paymentAccess && !paymentAccessError)) {
    return <main className="app-loading"><LoaderCircle className="spin" size={28} /><span>Checking membership access…</span></main>
  }
  if (user && emailVerified && !paymentAccess?.isAdmin && paymentAccess?.subscription?.status !== 'active') {
    return (
      <div className="app-shell min-h-screen">
        <MembershipPage
          access={paymentAccess}
          accessError={paymentAccessError}
          notify={notify}
          onRefresh={refreshPaymentAccess}
        />
        <Toast dismiss={() => setToast(null)} toast={toast} />
      </div>
    )
  }

  return (
    <div className="app-shell min-h-screen">
      <Header
        isSuperadmin={paymentAccess?.isAdmin}
        onAuthOpen={showAuth}
        onNotificationsOpen={openNotifications}
        onMobileSearch={focusMobileDiscoverySearch}
        onSearchChange={updateDiscoverySearch}
        onSearchFocus={focusDiscoverySearch}
        searchValue={searchValue}
        notify={notify}
        unreadCount={notifications.filter((item) => !item.isRead).length}
      />
      <div className={`workspace${location.pathname === '/account' ? ' account-workspace' : ''}`}>
        <Sidebar onAuthOpen={showAuth} profile={profile} user={user} />
        <main className={`main-content ${location.pathname === '/account' ? 'account-main' : ''}`}>
          <Routes>
            <Route element={<Discover configured={configured} connections={connections} notify={notify} onAuthOpen={showAuth} onSearchChange={updateDiscoverySearch} profile={profile} requests={requests} search={searchValue} searchInputRef={discoverySearchInput} user={user} />} path="/" />
            <Route element={user && emailVerified ? <AccountDashboard connections={connections} isAdmin={paymentAccess?.isAdmin} membership={paymentAccess?.subscription?.status === 'active' ? paymentAccess.subscription : null} notify={notify} profile={profile} requests={requests} /> : <Navigate replace to="/login" />} path="/account" />
            <Route element={user && emailVerified ? <MembershipPage access={paymentAccess} accessError={paymentAccessError} notify={notify} onRefresh={refreshPaymentAccess} /> : <Navigate replace to="/login" />} path="/membership" />
            <Route element={<Navigate replace to="/superadmin/dashboard" />} path="/admin/payments" />
            <Route element={<Navigate replace to="/" />} path="*" />
          </Routes>
        </main>
        <RightSidebar />
      </div>
      <Toast dismiss={() => setToast(null)} toast={toast} />
    </div>
  )
}

export default function App() {
  return <AppLayout />
}
