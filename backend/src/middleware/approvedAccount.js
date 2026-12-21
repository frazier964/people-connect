const { db } = require("../config/firebase");
const { accountApprovalStatus } = require("../config/accountApproval");

async function requireApprovedAccount(req, res, next) {
  try {
    const profile = await db.collection("users").doc(req.user.uid).get();
    if (!profile.exists) {
      return res.status(404).json({ success: false, message: "Account profile was not found." });
    }
    if (accountApprovalStatus(profile.data()) !== "approved") {
      return res.status(403).json({
        success: false,
        message: "Your account must be approved before requesting membership.",
        accountStatus: accountApprovalStatus(profile.data()),
      });
    }
    return next();
  } catch (error) {
    console.error("Account approval check failed:", error.message);
    return res.status(500).json({ success: false, message: "Unable to verify account approval." });
  }
}

module.exports = requireApprovedAccount;
