import { ArrowUpRight, CalendarDays, Clock3, Mail, MapPin, Phone, Send, Sparkles } from 'lucide-react'

function initials(name = '') {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?'
}

export default function ProfileCard({ now, profile, status, onConnect, onOpen }) {
  const outgoing = status === 'pending'
  const connected = status === 'connected'
  const incoming = status === 'received'
  const days = profile.preferredDays?.slice(0, 3) || []
  const joined = profile.createdAt?.toDate?.()
  const joinedLabel = joined
    ? `Joined ${new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' }).format(joined)}`
    : 'Recently joined'
  const membershipExpiresAt = profile.membershipExpiresAt?.toDate?.() || new Date(profile.membershipExpiresAt)
  const activeMembership = profile.membershipPackageId && membershipExpiresAt.getTime() > now

  return (
    <article className="profile-card">
      <div className="profile-card-top">
        <div className="avatar avatar-large">
          {profile.avatarUrl ? <img alt="" decoding="async" loading="lazy" src={profile.avatarUrl} /> : <span>{initials(profile.fullName)}</span>}
        </div>
        <button className="open-profile" onClick={() => onOpen(profile)} type="button" aria-label={`View ${profile.fullName}'s profile`}><ArrowUpRight size={17} /></button>
      </div>
      <div className="profile-identity">
        <h3>{profile.fullName || 'People Connect member'}</h3>
        <span className="username">@{profile.username || 'member'}</span>
        {activeMembership && profile.membershipPackageId !== 'basic' && (
          <span className={`profile-membership-badge${profile.membershipPackageId.startsWith('vip-') ? ' vip' : ''}`}>
            <Sparkles size={12} /> {profile.membershipPackageName} member
          </span>
        )}
        {profile.profession && <span className="profile-account-detail">{profile.profession}</span>}
      </div>
      {profile.bio && <p className="profile-bio">{profile.bio}</p>}
      <div className="profile-meta">
        {profile.location && <span><MapPin size={14} />{profile.location}</span>}
        {profile.phone && <a href={`tel:${profile.phone}`}><Phone size={14} />{profile.phone}</a>}
        {profile.email && <a href={`mailto:${profile.email}`}><Mail size={14} />{profile.email}</a>}
        {profile.availability && <span><Clock3 size={14} />{profile.availability}</span>}
        {days.length > 0 && <span><CalendarDays size={14} />{days.join(', ')}{profile.preferredDays.length > 3 ? ' +' : ''}{profile.preferredTime ? ` · ${profile.preferredTime}` : ''}</span>}
      </div>
      {profile.skills?.length > 0 && (
        <div className="interest-list">
          {profile.skills.slice(0, 3).map((skill) => <span className="interest-chip" key={skill}>{skill}</span>)}
          {profile.skills.length > 3 && <span className="interest-chip more-chip">+{profile.skills.length - 3}</span>}
        </div>
      )}
      {profile.interests?.length > 0 && (
        <div className="interest-list">
          {profile.interests.slice(0, 4).map((interest) => <span className="interest-chip" key={interest}>{interest}</span>)}
          {profile.interests.length > 4 && <span className="interest-chip more-chip">+{profile.interests.length - 4}</span>}
        </div>
      )}
      <div className="profile-card-footer">
        <div className="joined-label"><Sparkles size={14} /> {joinedLabel}</div>
        <button className={`button connect-button ${connected ? 'connected' : ''}`} disabled={outgoing || connected} onClick={() => onConnect(profile)} type="button">
          {connected ? 'Connected' : outgoing ? 'Requested' : incoming ? 'View request' : <><Send size={14} /> Connect</>}
        </button>
      </div>
    </article>
  )
}
