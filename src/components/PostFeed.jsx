import { useEffect, useState } from 'react'
import { Check, Edit3, Globe2, LoaderCircle, MessageSquareText, Plus, Trash2, X } from 'lucide-react'
import { createPost, editPost, fetchMorePosts, removePost, subscribeToPosts } from '../lib/posts'

function initials(name = '') {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'PC'
}

function formatPostDate(timestamp) {
  const date = timestamp?.toDate?.()
  if (!date) return 'Just now'
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

function PostCard({ post, user, notify }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(post.content)
  const [busy, setBusy] = useState(false)
  const isOwner = user?.uid === post.authorId

  async function saveEdit(event) {
    event.preventDefault()
    setBusy(true)
    try {
      await editPost(post.id, draft)
      setEditing(false)
      notify('Your post has been updated.')
    } catch (error) {
      notify(error.message || 'Unable to update your post.', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function deleteOwnPost() {
    if (!window.confirm('Delete this post? This cannot be undone.')) return
    setBusy(true)
    try {
      await removePost(post.id)
      notify('Your post has been deleted.')
    } catch (error) {
      notify(error.message || 'Unable to delete your post.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const avatar = post.authorAvatarUrl

  return (
    <article className="post-card">
      <header className="post-card-header">
        <span className="avatar">{avatar ? <img alt="" src={avatar} /> : <span>{initials(post.authorName)}</span>}</span>
        <div className="post-author">
          <strong>{post.authorName}</strong>
          <span>@{post.authorUsername} · {formatPostDate(post.createdAt)}{post.updatedAt?.toMillis?.() !== post.createdAt?.toMillis?.() ? ' · Edited' : ''}</span>
        </div>
        {isOwner && (
          <div className="post-owner-actions">
            {!editing && <button aria-label="Edit your post" className="icon-button" disabled={busy} onClick={() => { setDraft(post.content); setEditing(true) }} type="button"><Edit3 size={16} /></button>}
            <button aria-label="Delete your post" className="icon-button post-delete-button" disabled={busy} onClick={deleteOwnPost} type="button"><Trash2 size={16} /></button>
          </div>
        )}
      </header>
      {editing ? (
        <form className="post-edit-form" onSubmit={saveEdit}>
          <textarea aria-label="Edit post" maxLength="2000" onChange={(event) => setDraft(event.target.value)} required rows="4" value={draft} />
          <div className="post-edit-actions">
            <span>{draft.length}/2000</span>
            <button className="button button-outline small-button" disabled={busy} onClick={() => setEditing(false)} type="button"><X size={14} /> Cancel</button>
            <button className="button button-primary small-button" disabled={busy || !draft.trim()} type="submit">{busy ? <LoaderCircle className="spin" size={14} /> : <Check size={14} />} Save</button>
          </div>
        </form>
      ) : (
        <p className="post-content">{post.content}</p>
      )}
      <footer className="post-card-footer"><MessageSquareText size={14} /><span>Public post · Read-only for everyone else</span></footer>
    </article>
  )
}

export default function PostFeed({ configured, user, profile, notify }) {
  const [posts, setPosts] = useState([])
  const [cursor, setCursor] = useState(null)
  const [hasMore, setHasMore] = useState(false)
  const [content, setContent] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    if (!configured) return undefined
    return subscribeToPosts((page) => {
      setPosts(page.posts)
      setCursor(page.cursor)
      setHasMore(page.hasMore)
      setLoadError('')
      setLoading(false)
    }, (error) => {
      console.error('Unable to load public posts.', error)
      setLoadError('Posts are unavailable right now. Please try again later.')
      setLoading(false)
    })
  }, [configured])

  async function loadMore() {
    if (!cursor || loadingMore) return
    setLoadingMore(true)
    try {
      const page = await fetchMorePosts(cursor)
      setPosts((current) => [...current, ...page.posts.filter((post) => !current.some((item) => item.id === post.id))])
      setCursor(page.cursor)
      setHasMore(page.hasMore)
    } catch (error) {
      notify(error.message || 'Unable to load older posts.', 'error')
    } finally {
      setLoadingMore(false)
    }
  }

  async function submitPost(event) {
    event.preventDefault()
    if (!profile) {
      notify('Your profile is still loading. Please try again.', 'error')
      return
    }
    setSubmitting(true)
    try {
      await createPost(profile, content)
      setContent('')
      notify('Your post is now public.')
    } catch (error) {
      notify(error.message || 'Unable to publish your post.', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section aria-labelledby="public-posts-title" className="post-feed-section">
      <div className="post-feed-heading">
        <div><p className="eyebrow">COMMUNITY CONVERSATION</p><h2 id="public-posts-title">Public posts <span>{posts.length}</span></h2></div>
        <span className="post-public-note"><Globe2 size={15} /> Everyone can read</span>
      </div>
      {user && (
        <form className="post-composer" onSubmit={submitPost}>
          <div className="post-composer-heading">
            <span className="avatar">{profile?.avatarUrl && profile?.showAvatar ? <img alt="" src={profile.avatarUrl} /> : <span>{initials(profile?.fullName)}</span>}</span>
            <strong>Share something with the community</strong>
          </div>
          <textarea aria-label="Write a public post" maxLength="2000" onChange={(event) => setContent(event.target.value)} placeholder="What’s on your mind?" required rows="3" value={content} />
          <div className="post-composer-footer">
            <span>Your name and username will be visible publicly. {content.length}/2000</span>
            <button className="button button-primary small-button" disabled={submitting || !content.trim()} type="submit">
              {submitting ? <LoaderCircle className="spin" size={15} /> : <><Plus size={15} /> Publish post</>}
            </button>
          </div>
        </form>
      )}
      {!configured ? (
        <p className="post-empty" role="status">Connect Firebase to load the public community feed.</p>
      ) : loading ? (
        <div className="post-loading"><LoaderCircle className="spin" size={19} /><span>Loading posts…</span></div>
      ) : loadError ? (
        <p className="post-empty" role="status">{loadError}</p>
      ) : posts.length ? (
        <>
          <div className="post-list">{posts.map((post) => <PostCard key={post.id} notify={notify} post={post} user={user} />)}</div>
          {hasMore && <button className="button button-outline post-load-more" disabled={loadingMore} onClick={loadMore} type="button">{loadingMore ? <LoaderCircle className="spin" size={15} /> : <Plus size={15} />} Load older posts</button>}
        </>
      ) : (
        <div className="post-empty"><MessageSquareText size={18} /><span>No posts yet. Start the conversation.</span></div>
      )}
    </section>
  )
}
