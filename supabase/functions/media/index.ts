import { createClient } from "npm:@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "npm:jose@6";

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);
const AVATAR_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
const MAX_VIDEO_SIZE = 50 * 1024 * 1024;
const MAX_AVATAR_SIZE = 5 * 1024 * 1024;
const BUCKETS = {
  avatar: "community-profile-images",
  image: "community-post-images",
  video: "community-post-videos",
};
const FIREBASE_JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"),
);
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, DELETE, OPTIONS",
};
let storageClient: ReturnType<typeof createClient> | null = null;

class RequestError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function getProjectId() {
  const projectId = Deno.env.get("FIREBASE_PROJECT_ID");
  if (!projectId) throw new RequestError("Firebase authentication is not configured.", 503);
  return projectId;
}

function getStorage() {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceRoleKey) {
    throw new RequestError("Supabase media storage is not configured.", 503);
  }
  if (!storageClient) {
    storageClient = createClient(url, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
  }
  return storageClient;
}

async function authenticate(request: Request): Promise<{ userId: string; token: string; projectId: string; payload: JWTPayload }> {
  const authorization = request.headers.get("authorization");
  const token = authorization?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) throw new RequestError("Sign in before managing media.", 401);

  const projectId = getProjectId();
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      algorithms: ["RS256"],
    }));
  } catch {
    throw new RequestError("Your sign-in has expired. Sign in again.", 401);
  }

  if (typeof payload.sub !== "string" || !payload.sub) {
    throw new RequestError("The Firebase token has no user ID.", 401);
  }
  if (payload.email_verified !== true) {
    throw new RequestError("Verify your email before uploading media.", 403);
  }
  return { userId: payload.sub, token, projectId, payload };
}

function requireSuperadmin(userId: string, payload: JWTPayload) {
  if (userId !== Deno.env.get("SUPERADMIN_UID")
    || payload.email !== "officialmablaryyvisuals@gmail.com"
    || payload.role !== "superadmin"
    || payload.email_verified !== true) {
    throw new RequestError("Superadmin access is required.", 403);
  }
}

async function requireActiveMembership(userId: string, token: string, projectId: string) {
  const documentUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/membershipAccess/${encodeURIComponent(userId)}`;
  let response: Response;
  try {
    response = await fetch(documentUrl, { headers: { Authorization: `Bearer ${token}` } });
  } catch {
    throw new RequestError("Membership access could not be verified. Please try again.", 503);
  }
  if (response.status === 404) {
    throw new RequestError("An active membership is required to upload media.", 403);
  }
  if (!response.ok) {
    throw new RequestError("Membership access could not be verified. Please try again.", 503);
  }
  const document = await response.json() as {
    fields?: {
      status?: { stringValue?: unknown };
      accountStatus?: { stringValue?: unknown };
      expiresAt?: { timestampValue?: unknown };
    };
  };
  const status = document.fields?.status?.stringValue;
  const accountStatus = document.fields?.accountStatus?.stringValue;
  const expiresAt = document.fields?.expiresAt?.timestampValue;
  const expiresAtMillis = typeof expiresAt === "string" ? Date.parse(expiresAt) : Number.NaN;
  if ((accountStatus !== undefined && accountStatus !== "approved")
    || status !== "active" || !Number.isFinite(expiresAtMillis) || expiresAtMillis <= Date.now()) {
    throw new RequestError("An active membership is required to upload media.", 403);
  }
}

function safeFileName(name: unknown) {
  if (typeof name !== "string" || !name.trim()) return "attachment";
  return name.normalize("NFKD").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120) || "attachment";
}

function uploadDestination(userId: string, body: Record<string, unknown>) {
  const { purpose, contentType, size } = body;
  if (!Number.isSafeInteger(size) || (size as number) <= 0) {
    throw new RequestError("The uploaded file size is invalid.");
  }

  if (purpose === "avatar") {
    if (!AVATAR_TYPES.has(contentType as string)) {
      throw new RequestError("Choose a JPG, PNG, or WebP profile photo.");
    }
    if ((size as number) >= MAX_AVATAR_SIZE) {
      throw new RequestError("Profile photos must be smaller than 5 MB.");
    }
    return {
      bucketType: "avatar" as const,
      path: `profilePictures/${userId}/${crypto.randomUUID()}_${safeFileName(body.name)}`,
    };
  }

  if (purpose !== "post") throw new RequestError("Choose a valid media upload type.");
  if (typeof body.postId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(body.postId)
    || !Number.isInteger(body.index) || (body.index as number) < 0 || (body.index as number) > 4) {
    throw new RequestError("The post media destination is invalid.");
  }

  let bucketType: "image" | "video";
  let mediaType: "image" | "video";
  if (IMAGE_TYPES.has(contentType as string)) {
    if ((size as number) > MAX_IMAGE_SIZE) throw new RequestError("Photos must be 10 MB or smaller.");
    bucketType = "image";
    mediaType = "image";
  } else if (VIDEO_TYPES.has(contentType as string)) {
    if ((size as number) > MAX_VIDEO_SIZE) throw new RequestError("Videos must be 50 MB or smaller.");
    bucketType = "video";
    mediaType = "video";
  } else {
    throw new RequestError("Choose a supported photo or video.");
  }

  return {
    bucketType,
    path: `postMedia/${userId}/${body.postId}/${body.index}_${mediaType}_${crypto.randomUUID()}_${safeFileName(body.name).slice(0, 85)}`,
  };
}

function bucketTypeForPath(userId: string, path: unknown) {
  if (typeof path !== "string" || path.length > 512) return null;
  const parts = path.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) return null;
  if (parts.length === 3 && parts[0] === "profilePictures" && parts[1] === userId
    && /^[A-Za-z0-9._-]+$/.test(parts[2])) return "avatar";
  if (parts.length !== 4 || parts[0] !== "postMedia" || parts[1] !== userId
    || !/^[A-Za-z0-9_-]{1,128}$/.test(parts[2])) return null;

  const typedFile = parts[3].match(/^[0-4]_(image|video)_[A-Za-z0-9._-]{1,130}$/);
  if (typedFile) return typedFile[1] as "image" | "video";
  if (/^[A-Za-z0-9._-]{1,130}$/.test(parts[3])) return "image";
  return null;
}

async function readJson(request: Request) {
  try {
    const body = await request.json();
    if (body && typeof body === "object" && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    throw new RequestError("The request body must be valid JSON.");
  }
  throw new RequestError("The request body must be a JSON object.");
}

function errorResponse(error: unknown) {
  if (error instanceof RequestError) return jsonResponse({ success: false, message: error.message }, error.status);
  console.error("Supabase media operation failed:", error);
  return jsonResponse({ success: false, message: "Media storage failed. Please try again." }, 500);
}

async function signUpload(userId: string, body: Record<string, unknown>) {
  const destination = uploadDestination(userId, body);
  const bucket = BUCKETS[destination.bucketType];
  const client = getStorage();
  const { data, error } = await client.storage.from(bucket).createSignedUploadUrl(destination.path);
  if (error) throw error;
  const { data: publicData } = client.storage.from(bucket).getPublicUrl(destination.path);
  const supabaseUrl = new URL(Deno.env.get("SUPABASE_URL")!);
  const projectRef = supabaseUrl.hostname.split(".")[0];
  const tusEndpoint = supabaseUrl.hostname.endsWith(".supabase.co")
    ? `https://${projectRef}.storage.supabase.co/storage/v1/upload/resumable`
    : `${supabaseUrl.origin}/storage/v1/upload/resumable`;
  return {
    success: true,
    bucket,
    path: destination.path,
    token: data.token,
    url: publicData.publicUrl,
    tusEndpoint,
  };
}

async function deleteMedia(userId: string, body: Record<string, unknown>) {
  const paths = body.paths;
  if (!Array.isArray(paths) || paths.length > 100) throw new RequestError("The media deletion request is invalid.");
  const grouped = new Map<string, string[]>();
  for (const path of new Set(paths)) {
    const bucketType = bucketTypeForPath(userId, path);
    if (!bucketType) throw new RequestError("The media deletion request is invalid.");
    grouped.set(bucketType, [...(grouped.get(bucketType) || []), path as string]);
  }
  const client = getStorage();
  for (const [bucketType, bucketPaths] of grouped) {
    const { error } = await client.storage.from(BUCKETS[bucketType as keyof typeof BUCKETS]).remove(bucketPaths);
    if (error) throw error;
  }
  return { success: true };
}

async function listFiles(bucket: string, prefix: string): Promise<string[]> {
  const files: string[] = [];
  let offset = 0;
  while (true) {
    const { data, error } = await getStorage().storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (error) throw error;
    for (const entry of data) {
      const path = `${prefix}/${entry.name}`;
      if (entry.id == null) files.push(...await listFiles(bucket, path));
      else files.push(path);
    }
    if (data.length < 1000) return files;
    offset += data.length;
  }
}

async function deleteUserMedia(userId: string) {
  const files = await Promise.all([
    listFiles(BUCKETS.avatar, `profilePictures/${userId}`),
    listFiles(BUCKETS.image, `postMedia/${userId}`),
    listFiles(BUCKETS.video, `postMedia/${userId}`),
  ]);
  const client = getStorage();
  for (const [bucket, paths] of [[BUCKETS.avatar, files[0]], [BUCKETS.image, files[1]], [BUCKETS.video, files[2]]] as const) {
    for (let index = 0; index < paths.length; index += 1000) {
      const { error } = await client.storage.from(bucket).remove(paths.slice(index, index + 1000));
      if (error) throw error;
    }
  }
  return { success: true, deleted: files.flat().length };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { userId, token, projectId, payload } = await authenticate(request);
    const action = new URL(request.url).pathname.split("/").pop();
    if (action === "sign-upload" && request.method === "POST") {
      await requireActiveMembership(userId, token, projectId);
      return jsonResponse(await signUpload(userId, await readJson(request)));
    }
    if (action === "delete" && request.method === "POST") {
      return jsonResponse(await deleteMedia(userId, await readJson(request)));
    }
    if (action === "moderate-delete" && request.method === "POST") {
      requireSuperadmin(userId, payload);
      const body = await readJson(request);
      if (typeof body.userId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(body.userId)) {
        throw new RequestError("The post owner ID is invalid.");
      }
      return jsonResponse(await deleteMedia(body.userId, body));
    }
    if (action === "user-media" && request.method === "DELETE") {
      return jsonResponse(await deleteUserMedia(userId));
    }
    return jsonResponse({ success: false, message: "Media endpoint not found." }, 404);
  } catch (error) {
    return errorResponse(error);
  }
});
