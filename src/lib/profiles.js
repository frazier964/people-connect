export function publicProfileFrom(profile) {
  return {
    uid: profile.uid,
    fullName: profile.fullName,
    username: profile.username,
    bio: profile.bio,
    ...(profile.showPhone && profile.phone ? { phone: profile.phone } : {}),
    location: profile.location,
    ...(profile.showSchedule
      ? {
          availability: profile.availability,
          preferredDays: profile.preferredDays,
          preferredTime: profile.preferredTime,
        }
      : {}),
    interests: profile.interests,
    avatarUrl: profile.avatarUrl,
    isPublic: profile.isPublic,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  }
}
