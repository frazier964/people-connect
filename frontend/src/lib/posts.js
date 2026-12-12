import {
  addDoc, collection, deleteDoc, doc, getDocs, limit, onSnapshot, orderBy, query, serverTimestamp,
  startAfter, updateDoc,
} from 'firebase/firestore'
import { db } from '../firebase/firebase'

const POST_LIMIT = 30

function pageFromSnapshot(snapshot) {
  return {
    posts: snapshot.docs.map((item) => ({ id: item.id, ...item.data() })),
    cursor: snapshot.docs.at(-1) || null,
    hasMore: snapshot.docs.length === POST_LIMIT,
  }
}

export function subscribeToPosts(onPage, onError) {
  const postsQuery = query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(POST_LIMIT))
  return onSnapshot(postsQuery, (snapshot) => {
    onPage(pageFromSnapshot(snapshot))
  }, onError)
}

export async function fetchMorePosts(cursor) {
  if (!cursor) return { posts: [], cursor: null, hasMore: false }
  const snapshot = await getDocs(query(
    collection(db, 'posts'),
    orderBy('createdAt', 'desc'),
    startAfter(cursor),
    limit(POST_LIMIT),
  ))
  return pageFromSnapshot(snapshot)
}

export async function createPost(profile, content) {
  const text = content.trim()
  if (!text || text.length > 2000) throw new Error('Posts must contain between 1 and 2,000 characters.')
  if (!profile?.uid || !profile.fullName || !profile.username) {
    throw new Error('Complete your name and username before posting.')
  }
  await addDoc(collection(db, 'posts'), {
    authorId: profile.uid,
    authorName: profile.fullName,
    authorUsername: profile.username,
    authorAvatarUrl: profile.showAvatar ? profile.avatarUrl || '' : '',
    content: text,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
}

export async function editPost(postId, content) {
  const text = content.trim()
  if (!text || text.length > 2000) throw new Error('Posts must contain between 1 and 2,000 characters.')
  await updateDoc(doc(db, 'posts', postId), {
    content: text,
    updatedAt: serverTimestamp(),
  })
}

export async function removePost(postId) {
  await deleteDoc(doc(db, 'posts', postId))
}
