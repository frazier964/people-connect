const { db, FieldValue } = require("../config/firebase");

const STRING_LIMITS = {
  fullName: 80,
  bio: 240,
  phone: 40,
  location: 100,
  profession: 100,
  availability: 100,
  preferredTime: 40,
  avatarUrl: 2048,
};
const BOOLEAN_FIELDS = [
  "showBio", "showPhone", "showEmail", "showLocation", "showProfession",
  "showSkills", "showSchedule", "showInterests", "showAvatar", "isPublic",
];
const ARRAY_LIMITS = { skills: 20, preferredDays: 7, interests: 20 };
const ALLOWED_FIELDS = new Set([
  ...Object.keys(STRING_LIMITS), "username", ...BOOLEAN_FIELDS, ...Object.keys(ARRAY_LIMITS),
  "displayName", "photoURL",
]);

function badRequest(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function normalizeUpdates(body) {
  const unknown = Object.keys(body).find((field) => !ALLOWED_FIELDS.has(field));
  if (unknown) throw badRequest(`The profile field "${unknown}" cannot be updated.`);

  const updates = { ...body };
  if (updates.displayName !== undefined) {
    if (updates.fullName !== undefined) throw badRequest("Send fullName or displayName, not both.");
    updates.fullName = updates.displayName;
    delete updates.displayName;
  }
  if (updates.photoURL !== undefined) {
    if (updates.avatarUrl !== undefined) throw badRequest("Send avatarUrl or photoURL, not both.");
    updates.avatarUrl = updates.photoURL;
    delete updates.photoURL;
  }

  for (const [field, maxLength] of Object.entries(STRING_LIMITS)) {
    if (updates[field] === undefined) continue;
    if (typeof updates[field] !== "string" || updates[field].length > maxLength) {
      throw badRequest(`${field} must be text with no more than ${maxLength} characters.`);
    }
    updates[field] = updates[field].trim();
  }
  for (const field of BOOLEAN_FIELDS) {
    if (updates[field] !== undefined && typeof updates[field] !== "boolean") {
      throw badRequest(`${field} must be true or false.`);
    }
  }
  for (const [field, maxItems] of Object.entries(ARRAY_LIMITS)) {
    if (updates[field] === undefined) continue;
    if (!Array.isArray(updates[field]) || updates[field].length > maxItems
      || updates[field].some((value) => typeof value !== "string" || value.length > 100)) {
      throw badRequest(`${field} must be a list of up to ${maxItems} text items.`);
    }
  }
  if (updates.username !== undefined) {
    if (typeof updates.username !== "string") throw badRequest("username must be text.");
    updates.username = updates.username.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{2,99}$/.test(updates.username)) {
      throw badRequest("Use a username with 3–100 letters, numbers, dots, underscores, or hyphens.");
    }
  }
  if (!Object.keys(updates).length) throw badRequest("Provide at least one profile field to update.");
  return updates;
}

function publicProfileFrom(profile) {
  const projection = {
    uid: profile.uid,
    fullName: profile.fullName,
    username: profile.username,
    isPublic: profile.isPublic === true,
    createdAt: profile.createdAt,
    updatedAt: FieldValue.serverTimestamp(),
  };
  if (!projection.isPublic) return projection;
  const visibleFields = [
    ["showBio", "bio"], ["showPhone", "phone"], ["showEmail", "email"],
    ["showLocation", "location"], ["showProfession", "profession"],
    ["showSkills", "skills"], ["showInterests", "interests"], ["showAvatar", "avatarUrl"],
  ];
  for (const [visibility, field] of visibleFields) {
    if (profile[visibility] === true && profile[field]) projection[field] = profile[field];
  }
  if (profile.showSchedule === true) {
    for (const field of ["availability", "preferredDays", "preferredTime"]) {
      if (profile[field]?.length) projection[field] = profile[field];
    }
  }
  return projection;
}

const updateProfile = async (req, res) => {
  try {
    if (req.user.email_verified !== true) {
      return res.status(403).json({ success: false, message: "Verify your email before editing your profile." });
    }
    const updates = normalizeUpdates(req.body || {});
    const userRef = db.collection("users").doc(req.user.uid);
    const publicRef = db.collection("publicProfiles").doc(req.user.uid);

    await db.runTransaction(async (transaction) => {
      const userSnapshot = await transaction.get(userRef);
      if (!userSnapshot.exists) throw badRequest("Profile not found.", 404);
      const current = userSnapshot.data();
      const next = { ...current, ...updates, role: "user", updatedAt: FieldValue.serverTimestamp() };
      if (!next.fullName || !next.username) throw badRequest("Your profile needs a name and username.");

      const oldUsername = current.username;
      const newUsername = next.username;
      const newClaimRef = db.collection("usernames").doc(newUsername);
      const oldClaimRef = oldUsername && oldUsername !== newUsername
        ? db.collection("usernames").doc(oldUsername)
        : null;
      const newClaim = await transaction.get(newClaimRef);
      const oldClaim = oldClaimRef ? await transaction.get(oldClaimRef) : null;
      if (newClaim.exists && newClaim.data().uid !== req.user.uid) {
        throw badRequest("That username is already taken. Please choose another.", 409);
      }
      if (!newClaim.exists) {
        transaction.set(newClaimRef, { uid: req.user.uid, createdAt: FieldValue.serverTimestamp() });
      }
      if (oldClaim?.exists && oldClaim.data().uid === req.user.uid) transaction.delete(oldClaimRef);
      transaction.set(userRef, next);
      transaction.set(publicRef, publicProfileFrom(next));
    });

    const updated = await userRef.get();
    return res.status(200).json({ success: true, message: "Profile updated successfully.", profile: updated.data() });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error("Profile update error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to update your profile. Please try again." });
  }
};

const getProfile = async (req, res) => {
  try {
    const profileDoc = await db.collection("users").doc(req.user.uid).get();
    if (!profileDoc.exists) {
      return res.status(404).json({ success: false, message: "Profile not found." });
    }
    return res.status(200).json({ success: true, profile: profileDoc.data() });
  } catch (error) {
    console.error("Profile retrieval error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to retrieve your profile." });
  }
};

module.exports = { updateProfile, getProfile };
