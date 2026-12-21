import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore'
import { db } from '../firebase/firebase'

const PAGE_SIZE = 18
const QUERY_TIMEOUT_MS = 15000
const PROFILE_PRIORITY = { basic: 1, premium: 2, 'vip-weekly': 3, 'vip-monthly': 4 }

function rankProfiles(profiles) {
  return [...profiles].sort((first, second) => {
    const activePriority = (profile) => {
      const expiry = profile.membershipExpiresAt?.toMillis?.() || Date.parse(profile.membershipExpiresAt) || 0
      return expiry > Date.now() ? PROFILE_PRIORITY[profile.membershipPackageId] || 0 : 0
    }
    const priorityDifference = activePriority(second) - activePriority(first)
    if (priorityDifference) return priorityDifference
    return (second.createdAt?.toMillis?.() || 0) - (first.createdAt?.toMillis?.() || 0)
  })
}

function getServerSnapshot(reference) {
  return new Promise((resolve, reject) => {
    let unsubscribe = () => {}
    const timeout = setTimeout(() => {
      unsubscribe()
      reject(new Error('Firestore did not respond. Check that the database is enabled and reachable.'))
    }, QUERY_TIMEOUT_MS)

    unsubscribe = onSnapshot(
      reference,
      { includeMetadataChanges: true },
      (snapshot) => {
        if (snapshot.metadata.fromCache) return
        clearTimeout(timeout)
        unsubscribe()
        resolve(snapshot)
      },
      (error) => {
        clearTimeout(timeout)
        unsubscribe()
        reject(error)
      },
    )
  })
}

export async function fetchPublicProfiles(cursor = null) {
  const constraints = [
    where('isPublic', '==', true),
    orderBy('createdAt', 'desc'),
    limit(PAGE_SIZE),
  ]
  if (cursor) constraints.splice(2, 0, startAfter(cursor))
  let snapshot
  try {
    snapshot = await getServerSnapshot(query(collection(db, 'publicProfiles'), ...constraints))
  } catch (error) {
    const indexStillBuilding = error.code === 'failed-precondition'
      && /index/i.test(error.message || '')
    if (!indexStillBuilding) throw error

    // The composite isPublic + createdAt index can take a while to build.
    // Keep discovery available with the automatic isPublic single-field index
    // until Firestore can serve the normally ordered query.
    const publicSnapshot = await getServerSnapshot(query(
      collection(db, 'publicProfiles'),
      where('isPublic', '==', true),
    ))
    const orderedDocs = [...publicSnapshot.docs].sort((left, right) => {
      const leftCreatedAt = left.data().createdAt?.toMillis?.() || 0
      const rightCreatedAt = right.data().createdAt?.toMillis?.() || 0
      return rightCreatedAt - leftCreatedAt
    })
    const cursorIndex = cursor ? orderedDocs.findIndex((item) => item.id === cursor.id) : -1
    const pageDocs = orderedDocs.slice(cursorIndex + 1, cursorIndex + 1 + PAGE_SIZE)
    return {
      profiles: rankProfiles(pageDocs.map((item) => ({ id: item.id, ...item.data() }))),
      cursor: pageDocs.at(-1) || null,
      hasMore: cursorIndex + 1 + PAGE_SIZE < orderedDocs.length,
    }
  }
  return {
    profiles: rankProfiles(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))),
    cursor: snapshot.docs.at(-1) || null,
    hasMore: snapshot.docs.length === PAGE_SIZE,
  }
}

export async function sendConnectionRequest(sender, recipient) {
  if (!sender || sender === recipient) throw new Error('You cannot connect with yourself.')
  const requestId = `${sender}_${recipient}`
  const requestRef = doc(db, 'connectionRequests', requestId)
  const existing = await getDoc(requestRef)
  const batch = writeBatch(db)
  if (existing.exists()) {
    const status = existing.data().status
    if (status === 'pending' || status === 'accepted') {
      throw new Error(status === 'pending' ? 'A request is already pending.' : 'You are already connected.')
    }
    batch.update(requestRef, {
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  } else {
    batch.set(requestRef, {
      senderId: sender,
      recipientId: recipient,
      status: 'pending',
      createdAt: serverTimestamp(),
    })
  }
  batch.set(doc(collection(db, 'notifications')), {
    recipientId: recipient,
    senderId: sender,
    requestId,
    type: 'connection_request',
    isRead: false,
    createdAt: serverTimestamp(),
  })
  await batch.commit()
}

export async function updateConnectionRequest(request, status) {
  const requestRef = doc(db, 'connectionRequests', request.id)
  if (status !== 'accepted') {
    await updateDoc(requestRef, { status, updatedAt: serverTimestamp() })
    return
  }

  const participants = [request.senderId, request.recipientId].sort()
  const connectionId = participants.join('_')
  const batch = writeBatch(db)
  batch.update(requestRef, { status: 'accepted', updatedAt: serverTimestamp() })
  batch.set(doc(db, 'connections', connectionId), {
    participants,
    requestId: request.id,
    createdAt: serverTimestamp(),
  })
  batch.set(doc(collection(db, 'notifications')), {
    recipientId: request.senderId,
    senderId: request.recipientId,
    requestId: request.id,
    type: 'request_accepted',
    isRead: false,
    createdAt: serverTimestamp(),
  })
  await batch.commit()
}

export async function removeConnection(connection) {
  const batch = writeBatch(db)
  batch.delete(doc(db, 'connections', connection.id))
  batch.update(doc(db, 'connectionRequests', connection.requestId), {
    status: 'canceled',
    updatedAt: serverTimestamp(),
  })
  await batch.commit()
}

export function subscribeToRequests(userId, onRequests, onError) {
  const incomingQuery = query(
    collection(db, 'connectionRequests'),
    where('recipientId', '==', userId),
    where('status', '==', 'pending'),
  )
  const outgoingQuery = query(
    collection(db, 'connectionRequests'),
    where('senderId', '==', userId),
    where('status', '==', 'pending'),
  )
  let incoming = []
  let outgoing = []
  let ready = 0
  const publish = () => {
    ready += 1
    if (ready >= 2) onRequests({ incoming, outgoing })
  }
  const unsubscribeIncoming = onSnapshot(incomingQuery, (snapshot) => {
    incoming = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))
    publish()
  }, onError)
  const unsubscribeOutgoing = onSnapshot(outgoingQuery, (snapshot) => {
    outgoing = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))
    publish()
  }, onError)
  return () => {
    unsubscribeIncoming()
    unsubscribeOutgoing()
  }
}

export function subscribeToConnections(userId, onConnections, onError) {
  const connectionsQuery = query(
    collection(db, 'connections'),
    where('participants', 'array-contains', userId),
  )
  return onSnapshot(connectionsQuery, (snapshot) => {
    onConnections(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })))
  }, onError)
}

export function subscribeToNotifications(userId, onNotifications, onError) {
  const notificationsQuery = query(
    collection(db, 'notifications'),
    where('recipientId', '==', userId),
    orderBy('createdAt', 'desc'),
    limit(30),
  )
  return onSnapshot(notificationsQuery, (snapshot) => {
    onNotifications(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })))
  }, onError)
}

export async function markNotificationsRead(notifications) {
  const unread = notifications.filter((notification) => !notification.isRead)
  if (!unread.length) return
  const batch = writeBatch(db)
  unread.forEach((notification) => {
    batch.update(doc(db, 'notifications', notification.id), { isRead: true })
  })
  await batch.commit()
}

export async function fetchProfilesByIds(ids) {
  const snapshots = await Promise.all(ids.map(async (id) => {
    try {
      return await getDoc(doc(db, 'publicProfiles', id))
    } catch (error) {
      if (error.code === 'permission-denied') return null
      throw error
    }
  }))
  return snapshots
    .filter((snapshot) => snapshot?.exists())
    .map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }))
}
