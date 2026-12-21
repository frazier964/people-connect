export function publicProfileFrom(profile) {
  const publicProfile = {
    uid: profile.uid,
    fullName: profile.fullName,
    username: profile.username,
    isPublic: profile.isPublic === true,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  }
  if (profile.membershipPackageId) publicProfile.membershipPackageId = profile.membershipPackageId
  if (profile.membershipPackageName) publicProfile.membershipPackageName = profile.membershipPackageName
  if (profile.membershipExpiresAt) publicProfile.membershipExpiresAt = profile.membershipExpiresAt

  if (publicProfile.isPublic) {
    if (profile.showBio && profile.bio) publicProfile.bio = profile.bio
    if (profile.showPhone && profile.phone) publicProfile.phone = profile.phone
    if (profile.showEmail && profile.email) publicProfile.email = profile.email
    if (profile.showLocation && profile.location) publicProfile.location = profile.location
    if (profile.showProfession && profile.profession) publicProfile.profession = profile.profession
    if (profile.showSkills && profile.skills?.length) publicProfile.skills = profile.skills
    if (profile.showSchedule) {
      if (profile.availability) publicProfile.availability = profile.availability
      if (profile.preferredDays?.length) publicProfile.preferredDays = profile.preferredDays
      if (profile.preferredTime) publicProfile.preferredTime = profile.preferredTime
    }
    if (profile.showInterests && profile.interests?.length) publicProfile.interests = profile.interests
    if (profile.showAvatar && profile.avatarUrl) publicProfile.avatarUrl = profile.avatarUrl
  }

  return publicProfile
}
