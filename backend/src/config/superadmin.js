const OFFICIAL_SUPERADMIN_EMAIL = "officialmablaryyvisuals@gmail.com";

function isSuperadmin(user) {
  const configuredUid = process.env.SUPERADMIN_UID?.trim();
  return Boolean(
    configuredUid
      && user?.uid === configuredUid
      && user?.email?.toLowerCase() === OFFICIAL_SUPERADMIN_EMAIL
      && user?.email_verified === true
      && user?.role === "superadmin",
  );
}

module.exports = { OFFICIAL_SUPERADMIN_EMAIL, isSuperadmin };
