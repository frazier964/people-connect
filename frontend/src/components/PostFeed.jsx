import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Copy, Edit3, Globe2, Image, LoaderCircle, MessageCircle, MessageSquareText, MoreHorizontal, Plus, Send, ThumbsUp, Trash2, Video, X } from 'lucide-react'
import { useAuth } from '../context/auth'
import {
  createComment, createPost, editComment, editPost, fetchMorePosts, getPostEngagementCounts,
  MAX_IMAGE_SIZE, MAX_POST_MEDIA, MAX_VIDEO_SIZE, removeComment, removePost, reportPost,
  subscribeToComments, subscribeToPosts, subscribeToSavedPost, subscribeToUserReaction,
  togglePostLike, toggleSavedPost,
} from '../lib/posts'

function initials(name = '') {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'PC'
}

function formatPostDate(timestamp) {
  const date = timestamp?.toDate?.()
  if (!date) return 'Just now'
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

function renderPostContent(content) {
  const urlPattern = /(https?:\/\/[^\s]+)/g
  return content.split(urlPattern).map((part, index) => (
    /^https?:\/\//i.test(part)
      ? <a href={part} key={`${part}-${index}`} rel="noreferrer noopener" target="_blank">{part}</a>
      : part
  ))
}

function PostCard({ post, user, profile, notify }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(post.content)
  const [busy, setBusy] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [previewIndex, setPreviewIndex] = useState(null)
  const [expanded, setExpanded] = useState(false)
  const [counts, setCounts] = useState(null)
  const [liked, setLiked] = useState(false)
  const [saved, setSaved] = useState(false)
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [comments, setComments] = useState([])
  const [commentDraft, setCommentDraft] = useState('')
  const [editingComment, setEditingComment] = useState(null)
  const [editingCommentText, setEditingCommentText] = useState('')
  const [engagementBusy, setEngagementBusy] = useState(false)
  const [commentBusy, setCommentBusy] = useState(false)
  const [failedMedia, setFailedMedia] = useState({})
  const menuRef = useRef(null)
  const isOwner = user?.uid === post.authorId
  const content = post.content || ''
  const isLong = content.length > 600
  const attachments = Array.isArray(post.attachments) ? post.attachments.slice(0, MAX_POST_MEDIA) : []
  const preview = previewIndex === null ? null : attachments[previewIndex]

  useEffect(() => {
    if (previewIndex === null) return undefined
    function closeOnEscape(event) {
      if (event.key === 'Escape') setPreviewIndex(null)
      if (event.key === 'ArrowRight') setPreviewIndex((index) => (index + 1) % attachments.length)
      if (event.key === 'ArrowLeft') setPreviewIndex((index) => (index - 1 + attachments.length) % attachments.length)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [attachments.length, previewIndex])

  useEffect(() => {
    if (!menuOpen) return undefined
    function closeOutside(event) {
      if (!menuRef.current?.contains(event.target)) setMenuOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [menuOpen])

  useEffect(() => {
    let active = true
    getPostEngagementCounts(post.id)
      .then((nextCounts) => { if (active) setCounts(nextCounts) })
      .catch(() => { if (active) setCounts({ reactions: null, comments: null }) })
    const stopReaction = subscribeToUserReaction(post.id, user?.uid, setLiked)
    const stopSaved = subscribeToSavedPost(user?.uid, post.id, setSaved)
    return () => { active = false; stopReaction(); stopSaved() }
  }, [post.id, user?.uid])

  useEffect(() => {
    if (!commentsOpen) return undefined
    return subscribeToComments(post.id, (nextComments) => {
      setComments(nextComments)
      getPostEngagementCounts(post.id).then(setCounts).catch(() => {})
    }, (error) => notify(error.message || 'Unable to load comments.', 'error'))
  }, [commentsOpen, notify, post.id])

  async function copyPostLink() {
    const url = `${window.location.origin}/#post-${post.id}`
    try {
      await navigator.clipboard.writeText(url)
      notify('Post link copied.')
    } catch {
      window.prompt('Copy this post link:', url)
    }
    setMenuOpen(false)
  }

  async function toggleLike() {
    if (!user) { notify('Sign in to react to posts.', 'error'); return }
    setEngagementBusy(true)
    try {
      const nextLiked = await togglePostLike(post.id, user.uid)
      setLiked(nextLiked)
      setCounts((current) => current && ({ ...current, reactions: Math.max(0, (current.reactions ?? 0) + (nextLiked ? 1 : -1)) }))
    } catch (error) {
      notify(error.message || 'Unable to update your reaction.', 'error')
    } finally {
      setEngagementBusy(false)
    }
  }

  async function toggleSave() {
    if (!user) { notify('Sign in to save posts.', 'error'); return }
    setEngagementBusy(true)
    try {
      const nextSaved = await toggleSavedPost(user.uid, post.id)
      setSaved(nextSaved)
      notify(nextSaved ? 'Post saved to your account.' : 'Post removed from your saved items.')
    } catch (error) {
      notify(error.message || 'Unable to save this post.', 'error')
    } finally {
      setEngagementBusy(false)
    }
    setMenuOpen(false)
  }

  async function submitComment(event) {
    event.preventDefault()
    if (!user) { notify('Sign in to comment.', 'error'); return }
    setCommentBusy(true)
    try {
      await createComment(post.id, profile, commentDraft)
      setCommentDraft('')
    } catch (error) {
      notify(error.message || 'Unable to add your comment.', 'error')
    } finally {
      setCommentBusy(false)
    }
  }

  async function saveComment(commentId) {
    setCommentBusy(true)
    try {
      await editComment(post.id, commentId, editingCommentText)
      setEditingComment(null)
      setEditingCommentText('')
    } catch (error) {
      notify(error.message || 'Unable to update your comment.', 'error')
    } finally {
      setCommentBusy(false)
    }
  }

  async function deleteComment(commentId) {
    if (!window.confirm('Delete your comment?')) return
    setCommentBusy(true)
    try {
      await removeComment(post.id, commentId)
    } catch (error) {
      notify(error.message || 'Unable to delete your comment.', 'error')
    } finally {
      setCommentBusy(false)
    }
  }

  async function reportThisPost() {
    if (!user) { notify('Sign in to report a post.', 'error'); return }
    const reason = window.prompt('What should we know about this post?')
    if (!reason?.trim()) return
    try {
      await reportPost(post.id, user.uid, reason)
      notify('Thanks. Your report was sent for review.')
    } catch (error) {
      notify(error.code === 'permission-denied' ? 'You have already reported this post.' : error.message || 'Unable to submit this report.', 'error')
    }
    setMenuOpen(false)
  }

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
    <article className="post-card" id={`post-${post.id}`}>
      <header className="post-card-header">
        <span className="avatar">{avatar ? <img alt="" src={avatar} /> : <span>{initials(post.authorName)}</span>}</span>
        <div className="post-author">
          <strong>{post.authorName}</strong>
          <span>@{post.authorUsername} · {formatPostDate(post.createdAt)}{post.updatedAt?.toMillis?.() !== post.createdAt?.toMillis?.() ? ' · Edited' : ''}</span>
          {post.promoted && <small className="post-promoted-label">Promoted · {post.membershipPackageName}</small>}
        </div>
        <div className="post-options" ref={menuRef}>
          <button aria-expanded={menuOpen} aria-label="Post options" className="icon-button" onClick={() => setMenuOpen((open) => !open)} type="button"><MoreHorizontal size={18} /></button>
          {menuOpen && <div className="post-options-menu" role="menu">
            <button onClick={copyPostLink} role="menuitem" type="button"><Copy size={15} /> Copy post link</button>
            {user && <button disabled={engagementBusy} onClick={toggleSave} role="menuitem" type="button"><Check size={15} /> {saved ? 'Remove saved post' : 'Save post'}</button>}
            {isOwner && !editing && <button onClick={() => { setDraft(content); setEditing(true); setMenuOpen(false) }} role="menuitem" type="button"><Edit3 size={15} /> Edit post</button>}
            {isOwner && <button className="post-menu-delete" disabled={busy} onClick={() => { setMenuOpen(false); deleteOwnPost() }} role="menuitem" type="button"><Trash2 size={15} /> Delete post</button>}
            {user && !isOwner && <button onClick={reportThisPost} role="menuitem" type="button">Report post</button>}
          </div>}
        </div>
      </header>
      {editing ? (
        <form className="post-edit-form" onSubmit={saveEdit}>
          <textarea aria-label="Edit post" maxLength="2000" onChange={(event) => setDraft(event.target.value)} required={attachments.length === 0} rows="4" value={draft} />
          <div className="post-edit-actions">
            <span>{draft.length}/2000</span>
            <button className="button button-outline small-button" disabled={busy} onClick={() => setEditing(false)} type="button"><X size={14} /> Cancel</button>
            <button className="button button-primary small-button" disabled={busy || (!draft.trim() && attachments.length === 0)} type="submit">{busy ? <LoaderCircle className="spin" size={14} /> : <Check size={14} />} Save</button>
          </div>
        </form>
      ) : (
        <p className={`post-content ${isLong && !expanded ? 'post-content-collapsed' : ''}`}>
          {renderPostContent(isLong && !expanded ? `${content.slice(0, 600).trimEnd()}…` : content)}
          {isLong && <button className="read-more-button" onClick={() => setExpanded((value) => !value)} type="button">{expanded ? 'Show less' : 'Read more'}</button>}
        </p>
      )}
      {attachments.length > 0 && <div className={`post-media-grid media-count-${Math.min(4, attachments.length)}`}>
        {attachments.slice(0, 4).map((attachment, index) => <div className="post-media-item" key={attachment.path || attachment.url}>
          {failedMedia[attachment.path || attachment.url]
            ? <div className="media-error"><Image size={20} /><span>This media could not be loaded.</span></div>
            : attachment.type === 'video'
              ? <video aria-label={attachment.name || 'Post video'} className="post-video" controls key={attachment.path || attachment.url} onError={() => setFailedMedia((current) => ({ ...current, [attachment.path || attachment.url]: true }))} preload="metadata" src={attachment.url} />
              : <button aria-label={`View photo ${index + 1}: ${attachment.name || 'Post photo'}`} className="post-image-button" onClick={() => setPreviewIndex(index)} type="button"><img alt={attachment.name || `Post photo ${index + 1}`} loading="lazy" onError={() => setFailedMedia((current) => ({ ...current, [attachment.path || attachment.url]: true }))} src={attachment.url} /></button>}
          {index === 3 && attachments.length > 4 && <button aria-label={`View all ${attachments.length} attachments`} className="media-more-overlay" onClick={() => setPreviewIndex(index)} type="button">+{attachments.length - 4}</button>}
        </div>)}
      </div>}
      <div className="post-engagement-summary"><span>{counts?.reactions ?? '—'} likes</span><button onClick={() => setCommentsOpen((open) => !open)} type="button">{counts?.comments ?? '—'} comments</button></div>
      <div className="post-action-row">
        <button aria-pressed={liked} className={liked ? 'post-action active' : 'post-action'} disabled={engagementBusy} onClick={toggleLike} type="button"><ThumbsUp size={16} /> Like</button>
        <button aria-expanded={commentsOpen} className="post-action" onClick={() => setCommentsOpen((open) => !open)} type="button"><MessageCircle size={16} /> Comment</button>
        <button className="post-action" onClick={copyPostLink} type="button"><Copy size={16} /> Share</button>
      </div>
      {commentsOpen && <section aria-label="Post comments" className="post-comments">
        {user ? <form className="comment-composer" onSubmit={submitComment}>
          <span className="avatar">{profile?.avatarUrl && profile?.showAvatar ? <img alt="" src={profile.avatarUrl} /> : <span>{initials(profile?.fullName)}</span>}</span>
          <input aria-label="Write a comment" maxLength="1000" onChange={(event) => setCommentDraft(event.target.value)} placeholder="Write a comment…" value={commentDraft} />
          <button aria-label="Send comment" disabled={commentBusy || !commentDraft.trim()} type="submit"><Send size={16} /></button>
        </form> : <p className="comments-sign-in">Sign in to join the conversation.</p>}
        {comments.length === 0 ? <p className="comments-empty">No comments yet. Start the conversation.</p> : <div className="comment-list">{comments.map((comment) => <article className="comment-item" key={comment.id}>
          <span className="avatar">{comment.authorAvatarUrl ? <img alt="" src={comment.authorAvatarUrl} /> : <span>{initials(comment.authorName)}</span>}</span>
          <div className="comment-body"><strong>{comment.authorName} <small>@{comment.authorUsername}</small></strong>
            {editingComment === comment.id ? <div className="comment-edit"><input aria-label="Edit comment" maxLength="1000" onChange={(event) => setEditingCommentText(event.target.value)} value={editingCommentText} /><button disabled={commentBusy || !editingCommentText.trim()} onClick={() => saveComment(comment.id)} type="button">Save</button><button onClick={() => setEditingComment(null)} type="button">Cancel</button></div> : <p>{comment.content}</p>}
            <time>{formatPostDate(comment.createdAt)}</time>
          </div>
          {user?.uid === comment.authorId && editingComment !== comment.id && <div className="comment-actions"><button aria-label="Edit your comment" onClick={() => { setEditingComment(comment.id); setEditingCommentText(comment.content) }} type="button"><Edit3 size={13} /></button><button aria-label="Delete your comment" disabled={commentBusy} onClick={() => deleteComment(comment.id)} type="button"><Trash2 size={13} /></button></div>}
        </article>)}</div>}
        {counts?.comments > 50 && <p className="comments-truncated">Showing the 50 most recent comments.</p>}
      </section>}
      <footer className="post-card-footer"><Globe2 size={14} /><span>Public post</span></footer>
      {preview && createPortal(
        <div aria-label="Post attachment preview" aria-modal="true" className="media-lightbox" onClick={() => setPreviewIndex(null)} role="dialog">
          <button aria-label="Close preview" className="media-lightbox-close" onClick={() => setPreviewIndex(null)} type="button"><X size={22} /></button>
          {attachments.length > 1 && <button aria-label="Previous attachment" className="media-lightbox-nav previous" onClick={(event) => { event.stopPropagation(); setPreviewIndex((previewIndex - 1 + attachments.length) % attachments.length) }} type="button">‹</button>}
          {failedMedia[preview.path || preview.url]
            ? <div className="media-error lightbox-error"><Image size={24} /><span>This media could not be loaded.</span></div>
            : preview.type === 'video' ? <video controls onClick={(event) => event.stopPropagation()} onError={() => setFailedMedia((current) => ({ ...current, [preview.path || preview.url]: true }))} src={preview.url} /> : <img alt={preview.name || 'Expanded post photo'} onClick={(event) => event.stopPropagation()} onError={() => setFailedMedia((current) => ({ ...current, [preview.path || preview.url]: true }))} src={preview.url} />}
          {attachments.length > 1 && <button aria-label="Next attachment" className="media-lightbox-nav next" onClick={(event) => { event.stopPropagation(); setPreviewIndex((previewIndex + 1) % attachments.length) }} type="button">›</button>}
        </div>,
        document.body,
      )}
    </article>
  )
}

export default function PostFeed({ configured, user, profile, notify }) {
  const { refreshProfile } = useAuth()
  const [posts, setPosts] = useState([])
  const [cursor, setCursor] = useState(null)
  const [hasMore, setHasMore] = useState(false)
  const [content, setContent] = useState('')
  const [files, setFiles] = useState([])
  const [mediaPermissionConfirmed, setMediaPermissionConfirmed] = useState(false)
  const previewUrls = useRef(new Set())
  const imageInput = useRef(null)
  const videoInput = useRef(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [rankingWarning, setRankingWarning] = useState('')

  useEffect(() => () => previewUrls.current.forEach((url) => URL.revokeObjectURL(url)), [])

  useEffect(() => {
    const postId = window.location.hash.match(/^#post-(.+)$/)?.[1]
    if (!postId || !posts.length) return
    document.getElementById(`post-${postId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [posts])

  useEffect(() => {
    if (!configured) return undefined
    return subscribeToPosts((page) => {
      setPosts(page.posts)
      setCursor(page.cursor)
      setHasMore(page.hasMore)
      setRankingWarning(page.rankingError ? 'Promoted ranking is unavailable. Showing newest posts instead.' : '')
      setLoadError('')
      setLoading(false)
    }, (error) => {
      console.error('Unable to load public posts.', error)
      setLoadError('Posts are unavailable right now. Please try again later.')
      setLoading(false)
    }, profile?.interests, (error) => {
      console.error('Unable to rank promoted posts.', error)
      setRankingWarning('Promoted ranking is unavailable. Showing newest posts instead.')
    })
  }, [configured, profile?.interests])

  async function loadMore() {
    if (!cursor || loadingMore) return
    setLoadingMore(true)
    try {
      const page = await fetchMorePosts(cursor, posts, profile?.interests)
      setPosts(page.posts)
      setCursor(page.cursor)
      setHasMore(page.hasMore)
      setRankingWarning(page.rankingError ? 'Promoted ranking is unavailable. Showing newest posts instead.' : '')
    } catch (error) {
      notify(error.message || 'Unable to load older posts.', 'error')
    } finally {
      setLoadingMore(false)
    }
  }

  async function submitPost(event) {
    event.preventDefault()
    if (files.length > 0 && !mediaPermissionConfirmed) {
      notify('Confirm that you have permission to publish these photos or videos.', 'error')
      return
    }
    setSubmitting(true)
    try {
      const postProfile = profile?.uid === user?.uid ? profile : await refreshProfile()
      if (!postProfile) throw new Error('We could not load your saved profile. Refresh the page and try again.')
      await createPost(postProfile, content, files.map((item) => item.file))
      setContent('')
      files.forEach((item) => previewUrls.current.delete(item.url) && URL.revokeObjectURL(item.url))
      setFiles([])
      setMediaPermissionConfirmed(false)
      notify('Your post is now public.')
    } catch (error) {
      notify(error.message || 'Unable to publish your post.', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  function selectFiles(event, selectedType) {
    const selected = [...(event.target.files || [])]
    event.target.value = ''
    const available = MAX_POST_MEDIA - files.length
    if (selected.length > available) notify(`You can attach up to ${MAX_POST_MEDIA} items per post.`, 'error')
    const accepted = selected.slice(0, Math.max(0, available)).filter((file) => {
      const typeMatches = selectedType === 'image'
        ? ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)
        : ['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type)
      const sizeLimit = selectedType === 'image' ? MAX_IMAGE_SIZE : MAX_VIDEO_SIZE
      if (!typeMatches) {
        notify(`Choose a ${selectedType} file for this attachment button.`, 'error')
        return false
      }
      if (file.size > sizeLimit) {
        notify(selectedType === 'image' ? 'Photos must be 10 MB or smaller.' : 'Videos must be 50 MB or smaller.', 'error')
        return false
      }
      return true
    }).map((file) => {
      const url = URL.createObjectURL(file)
      previewUrls.current.add(url)
      return { file, url }
    })
    if (accepted.length > 0) setMediaPermissionConfirmed(false)
    setFiles((current) => [...current, ...accepted].slice(0, MAX_POST_MEDIA))
  }

  return (
    <section aria-labelledby="public-posts-title" className="post-feed-section">
      <div className="post-feed-heading">
        <div><p className="eyebrow">COMMUNITY CONVERSATION</p><h2 id="public-posts-title">Public posts <span>{posts.length}</span></h2></div>
        <span className="post-public-note"><Globe2 size={15} /> Everyone can read</span>
      </div>
      {rankingWarning && <p className="post-ranking-note" role="status">{rankingWarning}</p>}
      {user && (
        <form className="post-composer" onSubmit={submitPost}>
          <div className="post-composer-heading">
            <span className="avatar">{profile?.avatarUrl && profile?.showAvatar ? <img alt="" src={profile.avatarUrl} /> : <span>{initials(profile?.fullName)}</span>}</span>
            <strong>Share something with the community</strong>
          </div>
          <textarea aria-label="Write a public post" maxLength="2000" onChange={(event) => setContent(event.target.value)} placeholder="What’s on your mind?" required={files.length === 0} rows="3" value={content} />
          {files.length > 0 && <div className="post-attachment-previews" aria-label="Selected attachments">{files.map(({ file, url }, index) => <div className="attachment-preview" key={`${file.name}-${file.lastModified}-${index}`}>
            {file.type.startsWith('video/') ? <video muted preload="metadata" src={url} /> : <img alt={`Preview of ${file.name}`} src={url} />}
            <span>{file.name}</span><button aria-label={`Remove ${file.name}`} disabled={submitting} onClick={() => { const removed = files[index]; previewUrls.current.delete(removed.url); URL.revokeObjectURL(removed.url); setFiles((current) => current.filter((_, itemIndex) => itemIndex !== index)); setMediaPermissionConfirmed(false) }} type="button"><X size={14} /></button>
          </div>)}</div>}
          {files.length > 0 && <label className="media-permission"><input checked={mediaPermissionConfirmed} onChange={(event) => setMediaPermissionConfirmed(event.target.checked)} required type="checkbox" /><span>I have permission to publish these photos or videos.</span></label>}
          <div className="post-composer-tools">
            <span>Add to your post</span>
            <button aria-label="Add photos" disabled={submitting || files.length >= MAX_POST_MEDIA} onClick={() => imageInput.current?.click()} title="Add photos" type="button"><Image size={17} /> Photo</button>
            <button aria-label="Add videos" disabled={submitting || files.length >= MAX_POST_MEDIA} onClick={() => videoInput.current?.click()} title="Add videos" type="button"><Video size={17} /> Video</button>
            <input accept="image/jpeg,image/png,image/webp,image/gif" hidden multiple onChange={(event) => selectFiles(event, 'image')} ref={imageInput} type="file" />
            <input accept="video/mp4,video/webm,video/quicktime" hidden multiple onChange={(event) => selectFiles(event, 'video')} ref={videoInput} type="file" />
          </div>
          <div className="post-composer-footer">
            <span className="post-publishing-note">Only share non-explicit imagery you have permission to publish. Your post will be public.<small>{content.length}/2000 · {files.length}/{MAX_POST_MEDIA} attachments</small></span>
            <button className="button button-primary small-button" disabled={submitting || (!content.trim() && files.length === 0) || (files.length > 0 && !mediaPermissionConfirmed)} type="submit">
              {submitting ? <><LoaderCircle className="spin" size={15} /> Uploading…</> : <><Plus size={15} /> Publish post</>}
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
          <div className="post-list">{posts.map((post) => <PostCard key={post.id} notify={notify} post={post} profile={profile} user={user} />)}</div>
          {hasMore && <button className="button button-outline post-load-more" disabled={loadingMore} onClick={loadMore} type="button">{loadingMore ? <LoaderCircle className="spin" size={15} /> : <Plus size={15} />} Load older posts</button>}
        </>
      ) : (
        <div className="post-empty"><MessageSquareText size={18} /><span>No posts yet. Start the conversation.</span></div>
      )}
    </section>
  )
}
