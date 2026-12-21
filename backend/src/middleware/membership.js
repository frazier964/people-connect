const { db } = require("../config/firebase");
const { subscriptionStatus } = require("../config/membership");

async function requireActiveMembership(req, res, next) {
  try {
    const subscription = await db.collection("subscriptions").doc(req.user.uid).get();
    if (!subscription.exists || subscriptionStatus(subscription.data()).status !== "active") {
      return res.status(403).json({
        success: false,
        message: "An active membership is required for this feature.",
      });
    }
    return next();
  } catch (error) {
    console.error("Membership access check failed:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to verify membership access.",
    });
  }
}

module.exports = requireActiveMembership;
