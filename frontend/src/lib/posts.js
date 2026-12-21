import {
  collection, deleteDoc, doc, getCountFromServer, getDoc, getDocs, limit, onSnapshot, orderBy,
  query, runTransaction, serverTimestamp, setDoc, startAfter, updateDoc, where, writeBatch,
} from 'firebase/firestore'
import { db } from '../firebase/firebase'
import { deleteMedia, uploadMedia } from './media'
import { fetchFeedMemberships } from './payments'

const POST_LIMIT = 30
export const MAX_POST_MEDIA = 5
export const MAX_IMAGE_SIZE = 10 * 1024 * 1024
export const MAX_VIDEO_SIZE = 50 * 1024 * 1024
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
const VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime'])

function pageFromSnapshot(snapshot) {
  return {
    posts: snapshot.docs.map((item) => ({ id: item.id, ...item.data() })),
    cursor: snapshot.docs.at(-1) || null,
    hasMore: snapshot.docs.length === POST_LIMIT,
  }
}

export function subscribeToPosts(onPage, onError, interests = [], onRankingError) {
  const postsQuery = query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(POST_LIMIT))
  let latestSnapshot = 0
  const unsubscribe = onSnapshot(postsQuery, (snapshot) => {
    const snapshotId = ++latestSnapshot
    const page = pageFromSnapshot(snapshot)
    rankPosts(page.posts, interests).then((posts) => {
      if (snapshotId === latestSnapshot) onPage({ ...page, posts, rankingError: '' })
    }).catch((error) => {
      if (snapshotId !== latestSnapshot) return
      onRankingError?.(error)
      onPage({ ...page, posts: sortNewestFirst(page.posts), rankingError: error.message })
    })
  }, onError)
  return () => {
    latestSnapshot += 1
    unsubscribe()
  }
}

export async function fetchMorePosts(cursor, existingPosts = [], interests = []) {
  if (!cursor) return { posts: [], cursor: null, hasMore: false }
  const snapshot = await getDocs(query(
    collection(db, 'posts'),
    orderBy('createdAt', 'desc'),
    startAfter(cursor),
    limit(POST_LIMIT),
  ))
  const page = pageFromSnapshot(snapshot)
  const postsById = new Map(existingPosts.map((post) => [post.id, post]))
  page.posts.forEach((post) => postsById.set(post.id, post))
  const allPosts = [...postsById.values()]
  try {
    return { ...page, posts: await rankPosts(allPosts, interests), rankingError: '' }
  } catch (error) {
    return { ...page, posts: sortNewestFirst(allPosts), rankingError: error.message }
  }
}

function sortNewestFirst(posts) {
  return [...posts].sort((first, second) => (
    (second.createdAt?.toMillis?.() || Date.parse(second.createdAt) || 0)
    - (first.createdAt?.toMillis?.() || Date.parse(first.createdAt) || 0)
  ))
}

function postQuality(post) {
  const textLength = (post.content || '').trim().length
  const textScore = Math.min(textLength / 300, 1)
  const mediaScore = post.attachments?.length ? 0.25 : 0
  return textScore * 0.75 + mediaScore
}

function postRelevance(post, interests = []) {
  const content = `${post.content || ''} ${post.authorName || ''}`.toLocaleLowerCase()
  return Math.min(interests.filter((interest) => {
    const keyword = typeof interest === 'string' ? interest.trim().toLocaleLowerCase() : ''
    return keyword.length > 2 && content.includes(keyword)
  }).length * 0.25, 1)
}

function diversifyAuthors(scoredPosts) {
  const remaining = [...scoredPosts].sort((first, second) => second.score - first.score)
  const ranked = []
  while (remaining.length) {
    const recentAuthors = new Set(ranked.slice(-2).map((post) => post.authorId))
    let nextIndex = remaining.findIndex((post) => !recentAuthors.has(post.authorId))
    if (nextIndex < 0) nextIndex = 0
    ranked.push(remaining.splice(nextIndex, 1)[0])
  }
  return ranked
}

async function rankPosts(posts, interests = []) {
  if (!posts.length) return posts
  const memberships = await fetchFeedMemberships(posts.map((post) => post.authorId))
  const membershipByUser = new Map(memberships.map((membership) => [membership.userId, membership]))
  const now = Date.now()
  const scoredPosts = posts.map((post) => {
    const membership = membershipByUser.get(post.authorId)
    const createdAt = post.createdAt?.toMillis?.() || Date.parse(post.createdAt) || 0
    const ageHours = Math.max(0, (now - createdAt) / (60 * 60 * 1000))
    const recencyScore = 1.5 * Math.exp(-ageHours / 72)
    const priorityScore = (membership?.priority || 0) * 0.4
    const qualityScore = postQuality(post) * 0.5
    const relevanceScore = postRelevance(post, interests) * 0.5
    return {
      ...post,
      membershipPackageId: membership?.packageId || '',
      membershipPackageName: membership?.packageName || '',
      promoted: Boolean(membership && membership.priority > 1),
      score: recencyScore + priorityScore + qualityScore + relevanceScore,
    }
  })
  return diversifyAuthors(scoredPosts)
}

export async function fetchPublicPostsForAuthor(authorId) {
  if (!authorId) return []
  const snapshot = await getDocs(query(
    collection(db, 'posts'),
    where('authorId', '==', authorId),
    limit(12),
  ))
  return snapshot.docs
    .map((item) => ({ id: item.id, ...item.data() }))
    .sort((first, second) => (second.createdAt?.toMillis?.() || 0) - (first.createdAt?.toMillis?.() || 0))
}

export async function createPost(profile, content, files = []) {
  const text = content.trim()
  if (text.length > 2000) throw new Error('Posts can be up to 2,000 characters.')
  if (!text && !files.length) throw new Error('Write something or attach a photo or video before posting.')
  if (files.length > MAX_POST_MEDIA) throw new Error(`Choose up to ${MAX_POST_MEDIA} photos or videos per post.`)
  if (!profile?.uid || !profile.fullName || !profile.username) {
    throw new Error('Complete your name and username before posting.')
  }
  for (const file of files) {
    const image = IMAGE_TYPES.has(file.type)
    const video = VIDEO_TYPES.has(file.type)
    const maxSize = image ? MAX_IMAGE_SIZE : MAX_VIDEO_SIZE
    if (!image && !video) throw new Error(`${file.name} is not a supported photo or video.`)
    if (file.size > maxSize) {
      throw new Error(image ? `${file.name} is too large. Photos must be 10 MB or smaller.` : `${file.name} is too large. Videos must be 50 MB or smaller.`)
    }
  }

  const postRef = doc(collection(db, 'posts'))
  const uploadedPaths = []
  try {
    const attachments = []
    for (const [index, file] of files.entries()) {
      const isImage = IMAGE_TYPES.has(file.type)
      const uploaded = await uploadMedia(file, { purpose: 'post', postId: postRef.id, index })
      uploadedPaths.push(uploaded.path)
      attachments.push({
        name: file.name.slice(0, 120),
        path: uploaded.path,
        type: isImage ? 'image' : 'video',
        url: uploaded.url,
      })
    }

    await setDoc(postRef, {
      authorId: profile.uid,
      authorName: profile.fullName,
      authorUsername: profile.username,
      authorAvatarUrl: profile.showAvatar ? profile.avatarUrl || '' : '',
      content: text,
      attachments,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  } catch (error) {
    try {
      await deleteMedia(uploadedPaths)
    } catch (cleanupError) {
      console.error('Unable to clean up uploaded post media.', cleanupError)
    }
    throw error
  }
}

export async function editPost(postId, content) {
  const text = content.trim()
  if (text.length > 2000) throw new Error('Posts can be up to 2,000 characters.')
  if (!text) {
    const snapshot = await getDoc(doc(db, 'posts', postId))
    if (!snapshot.data()?.attachments?.length) throw new Error('Add text or attach media before saving.')
  }
  await updateDoc(doc(db, 'posts', postId), {
    content: text,
    updatedAt: serverTimestamp(),
  })
}

export async function removePost(postId) {
  const postRef = doc(db, 'posts', postId)
  const snapshot = await getDoc(postRef)
  const paths = snapshot.data()?.attachments?.map((attachment) => attachment.path).filter(Boolean) || []
  const [comments, reactions] = await Promise.all([
    getDocs(collection(db, 'posts', postId, 'comments')),
    getDocs(collection(db, 'posts', postId, 'reactions')),
  ])
  const relatedDocs = [...comments.docs, ...reactions.docs]
  for (let index = 0; index < relatedDocs.length; index += 450) {
    const batch = writeBatch(db)
    relatedDocs.slice(index, index + 450).forEach((item) => batch.delete(item.ref))
    await batch.commit()
  }
  await deleteDoc(postRef)
  try {
    await deleteMedia(paths)
  } catch (error) {
    console.error('Unable to remove media for the deleted post.', error)
  }
}

export async function getPostEngagementCounts(postId) {
  const [reactions, comments] = await Promise.all([
    getCountFromServer(collection(db, 'posts', postId, 'reactions')),
    getCountFromServer(collection(db, 'posts', postId, 'comments')),
  ])
  return { reactions: reactions.data().count, comments: comments.data().count }
}

export function subscribeToUserReaction(postId, userId, onChange) {
  if (!userId) return () => {}
  return onSnapshot(doc(db, 'posts', postId, 'reactions', userId), (snapshot) => onChange(snapshot.exists()))
}

export async function togglePostLike(postId, userId) {
  if (!userId) throw new Error('Sign in to like a post.')
  const reactionRef = doc(db, 'posts', postId, 'reactions', userId)
  return runTransaction(db, async (transaction) => {
    const reaction = await transaction.get(reactionRef)
    if (reaction.exists()) {
      transaction.delete(reactionRef)
      return false
    }
    transaction.set(reactionRef, { userId, type: 'like', createdAt: serverTimestamp() })
    return true
  })
}

export function subscribeToComments(postId, onChange, onError) {
  const commentsQuery = query(collection(db, 'posts', postId, 'comments'), orderBy('createdAt', 'desc'), limit(50))
  return onSnapshot(commentsQuery, (snapshot) => {
    onChange(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })).reverse())
  }, onError)
}

export async function createComment(postId, profile, content) {
  const text = content.trim()
  if (!text || text.length > 1000) throw new Error('Comments must be between 1 and 1,000 characters.')
  if (!profile?.uid || !profile.fullName || !profile.username) throw new Error('Complete your profile before commenting.')
  await setDoc(doc(collection(db, 'posts', postId, 'comments')), {
    authorId: profile.uid,
    authorName: profile.fullName,
    authorUsername: profile.username,
    authorAvatarUrl: profile.showAvatar ? profile.avatarUrl || '' : '',
    content: text,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
}

export async function editComment(postId, commentId, content) {
  const text = content.trim()
  if (!text || text.length > 1000) throw new Error('Comments must be between 1 and 1,000 characters.')
  await updateDoc(doc(db, 'posts', postId, 'comments', commentId), { content: text, updatedAt: serverTimestamp() })
}

export async function removeComment(postId, commentId) {
  await deleteDoc(doc(db, 'posts', postId, 'comments', commentId))
}

export function subscribeToSavedPost(userId, postId, onChange) {
  if (!userId) return () => {}
  return onSnapshot(doc(db, 'users', userId, 'savedPosts', postId), (snapshot) => onChange(snapshot.exists()))
}

export async function toggleSavedPost(userId, postId) {
  if (!userId) throw new Error('Sign in to save a post.')
  const savedRef = doc(db, 'users', userId, 'savedPosts', postId)
  return runTransaction(db, async (transaction) => {
    const saved = await transaction.get(savedRef)
    if (saved.exists()) {
      transaction.delete(savedRef)
      return false
    }
    transaction.set(savedRef, { postId, savedAt: serverTimestamp() })
    return true
  })
}

export async function reportPost(postId, userId, reason) {
  const text = reason.trim()
  if (!text || text.length > 500) throw new Error('Add a short reason for the report.')
  await setDoc(doc(db, 'postReports', `${postId}_${userId}`), {
    postId,
    reporterId: userId,
    reason: text,
    createdAt: serverTimestamp(),
  })
}
