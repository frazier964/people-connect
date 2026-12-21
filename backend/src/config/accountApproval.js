function accountApprovalStatus(profile) {
  return profile?.accountStatus || "approved";
}

module.exports = { accountApprovalStatus };
