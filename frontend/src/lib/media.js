import { createClient } from '@supabase/supabase-js'
import { Upload } from 'tus-js-client'
import { auth } from '../firebase/firebase'

const RESUMABLE_UPLOAD_SIZE = 6 * 1024 * 1024
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY
const functionUrl = supabaseUrl ? `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/media` : ''
const supabase = supabaseUrl && supabaseKey
  ? createClient(supabaseUrl, supabaseKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })
  : null

async function mediaRequest(path, body) {
  if (!functionUrl || !supabaseKey) throw new Error('Media uploads are not configured. Set the Supabase URL and publishable key.')
  const user = auth.currentUser
  if (!user) throw new Error('Sign in before managing media.')
  const token = await user.getIdToken()
  const response = await fetch(`${functionUrl}${path}`, {
    method: path.endsWith('/user-media') ? 'DELETE' : 'POST',
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.message || `Media service returned ${response.status}.`)
  return result
}

export async function uploadMedia(file, details) {
  if (!supabase) {
    throw new Error('Media uploads are not configured. Set the Supabase URL and publishable key.')
  }
  const signedUpload = await mediaRequest('/sign-upload', {
    ...details,
    name: file.name,
    contentType: file.type,
    size: file.size,
  })
  if (file.size > RESUMABLE_UPLOAD_SIZE) {
    await new Promise((resolve, reject) => {
      const upload = new Upload(file, {
        endpoint: signedUpload.tusEndpoint,
        headers: {
          apikey: supabaseKey,
          'x-signature': signedUpload.token,
        },
        metadata: {
          bucketName: signedUpload.bucket,
          objectName: signedUpload.path,
          contentType: file.type,
          cacheControl: '3600',
        },
        chunkSize: RESUMABLE_UPLOAD_SIZE,
        retryDelays: [0, 3000, 5000, 10000, 20000],
        uploadDataDuringCreation: true,
        removeFingerprintOnSuccess: true,
        onError: reject,
        onSuccess: resolve,
      })
      upload.start()
    })
    return { path: signedUpload.path, url: signedUpload.url }
  }

  const { error } = await supabase.storage
    .from(signedUpload.bucket)
    .uploadToSignedUrl(signedUpload.path, signedUpload.token, file, {
      contentType: file.type,
      upsert: false,
    })
  if (error) throw new Error(error.message)
  return { path: signedUpload.path, url: signedUpload.url }
}

export async function deleteMedia(paths) {
  for (let index = 0; index < paths.length; index += 100) {
    await mediaRequest('/delete', { paths: paths.slice(index, index + 100) })
  }
}

export async function deleteUserMedia() {
  await mediaRequest('/user-media')
}

export async function deleteModeratedMedia(userId, paths) {
  if (!userId || !Array.isArray(paths) || paths.length > 5) {
    throw new Error('The moderation media request is invalid.')
  }
  if (paths.length) await mediaRequest('/moderate-delete', { userId, paths })
}
