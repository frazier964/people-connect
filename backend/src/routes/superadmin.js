const express = require("express");
const { FieldValue } = require("firebase-admin/firestore");

const verifyToken = require("../middleware/auth");
const requireSuperadmin = require("../middleware/superadmin");
const { db, auth } = require("../config/firebase");
const { accountApprovalStatus } = require("../config/accountApproval");
const { subscriptionStatus } = require("../config/membership");

const router = express.Router();
router.use(verifyToken, requireSuperadmin);

function publicRecord(record) {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [
    key,
    value?.toDate ? value.toDate().toISOString() : value,
  ]));
}

function decisionError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function sendError(res, error) {
  if (error.status) return res.status(error.status).json({ success: false, message: error.message });
  console.error("Superadmin operation failed:", error.message);
  return res.status(500).json({ success: false, message: "Unable to complete the Superadmin operation." });
}

function validReason(reason) {
  return typeof reason === "string" && reason.trim().length > 0 && reason.trim().length <= 500;
}

router.get("/me", (req, res) => {
  res.json({ success: true, superadmin: { uid: req.user.uid, email: req.user.email } });
});

router.get("/overview", async (req, res) => {
  try {
    const [usersSnapshot, subscriptionsSnapshot, paymentsSnapshot, reportsSnapshot] = await Promise.all([
      db.collection("users").get(),
      db.collection("subscriptions").get(),
      db.collection("paymentRequests").get(),
      db.collection("postReports").get(),
    ]);
    const users = usersSnapshot.docs.map((item) => item.data());
    const subscriptions = subscriptionsSnapshot.docs.map((item) => item.data());
    const payments = paymentsSnapshot.docs.map((item) => item.data());
    const now = Date.now();
    const currentMonthStart = new Date();
    currentMonthStart.setUTCDate(1);
    currentMonthStart.setUTCHours(0, 0, 0, 0);

    res.json({
      success: true,
      overview: {
        totalUsers: users.length,
        pendingAccounts: users.filter((user) => accountApprovalStatus(user) === "pending").length,
        approvedAccounts: users.filter((user) => accountApprovalStatus(user) === "approved").length,
        rejectedAccounts: users.filter((user) => accountApprovalStatus(user) === "rejected").length,
        suspendedAccounts: users.filter((user) => accountApprovalStatus(user) === "suspended").length,
        activeMemberships: subscriptions.filter((item) => subscriptionStatus(item, now).status === "active").length,
        expiredMemberships: subscriptions.filter((item) => subscriptionStatus(item, now).status === "expired").length,
        pendingMembershipRequests: payments.filter((item) => item.status === "awaiting_superadmin_approval").length,
        paymentVerificationPending: payments.filter((item) => item.status === "payment_verification_pending").length,
        verifiedPayments: payments.filter((item) => item.paymentStatus === "verified").length,
        unverifiedPayments: payments.filter((item) => item.paymentStatus !== "verified").length,
        reportedPosts: reportsSnapshot.size,
        monthlyRevenue: payments.reduce((total, item) => {
          const reviewedAt = item.reviewedAt?.toMillis?.() || 0;
          return item.status === "approved" && reviewedAt >= currentMonthStart.getTime()
            ? total + (item.confirmedAmount || 0)
            : total;
        }, 0),
      },
    });
  } catch (error) {
    sendError(res, error);
  }
});

router.get("/accounts", async (req, res) => {
  const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
  const statusFilter = typeof req.query.status === "string" ? req.query.status : "all";
  if (!["all", "pending", "approved", "rejected", "suspended"].includes(statusFilter)) {
    return res.status(400).json({ success: false, message: "Choose a valid account status filter." });
  }

  try {
    let snapshots;
    if (search) {
      const [emailResults, usernameResults] = await Promise.all([
        db.collection("users").orderBy("email").startAt(search).endAt(`${search}\uf8ff`).limit(50).get(),
        db.collection("users").orderBy("username").startAt(search).endAt(`${search}\uf8ff`).limit(50).get(),
      ]);
      snapshots = new Map([...emailResults.docs, ...usernameResults.docs].map((item) => [item.id, item]));
    } else {
      const result = await db.collection("users").orderBy("createdAt", "desc").limit(100).get();
      snapshots = new Map(result.docs.map((item) => [item.id, item]));
    }

    const accounts = [...snapshots.values()]
      .map((item) => ({ id: item.id, ...item.data(), accountStatus: accountApprovalStatus(item.data()) }))
      .filter((item) => statusFilter === "all" || item.accountStatus === statusFilter)
      .map((item) => ({
        uid: item.id,
        email: item.email || "",
        fullName: item.fullName || "",
        username: item.username || "",
        accountStatus: item.accountStatus,
        accountDecisionReason: item.accountDecisionReason || "",
        createdAt: item.createdAt,
      }));
    res.json({ success: true, accounts: accounts.map(publicRecord) });
  } catch (error) {
    sendError(res, error);
  }
});

router.get("/accounts/:uid", async (req, res) => {
  try {
    const [profileSnapshot, subscriptionSnapshot, paymentsSnapshot, userRecord] = await Promise.all([
      db.collection("users").doc(req.params.uid).get(),
      db.collection("subscriptions").doc(req.params.uid).get(),
      db.collection("paymentRequests").where("userId", "==", req.params.uid).get(),
      auth.getUser(req.params.uid),
    ]);
    if (!profileSnapshot.exists) return res.status(404).json({ success: false, message: "Account not found." });
    const profile = profileSnapshot.data();
    res.json({
      success: true,
      account: {
        uid: req.params.uid,
        email: userRecord.email || profile.email || "",
        emailVerified: userRecord.emailVerified,
        disabled: userRecord.disabled,
        profile: publicRecord(profile),
        accountStatus: accountApprovalStatus(profile),
        subscription: subscriptionSnapshot.exists ? publicRecord(subscriptionSnapshot.data()) : null,
        payments: paymentsSnapshot.docs.map((item) => publicRecord({ id: item.id, ...item.data() })),
      },
    });
  } catch (error) {
    sendError(res, error);
  }
});

router.post("/accounts/:uid/action", async (req, res) => {
  const { action, reason } = req.body || {};
  const uid = req.params.uid;
  if (!["approve", "reject", "suspend", "reactivate"].includes(action) || !validReason(reason)) {
    return res.status(400).json({ success: false, message: "Choose a valid account action and provide a reason." });
  }
  if (uid === req.user.uid) {
    return res.status(400).json({ success: false, message: "The Superadmin account cannot be changed here." });
  }

  try {
    const userRef = db.collection("users").doc(uid);
    const [profileSnapshot, authUser] = await Promise.all([userRef.get(), auth.getUser(uid)]);
    if (!profileSnapshot.exists) return res.status(404).json({ success: false, message: "Account not found." });
    const previousStatus = accountApprovalStatus(profileSnapshot.data());
    const nextStatus = {
      approve: "approved",
      reject: "rejected",
      suspend: "suspended",
      reactivate: "approved",
    }[action];
    const allowedFrom = {
      approve: ["pending", "rejected"],
      reject: ["pending"],
      suspend: ["approved"],
      reactivate: ["suspended"],
    }[action];
    if (!allowedFrom.includes(previousStatus)) {
      return res.status(409).json({ success: false, message: `Cannot ${action} an account with ${previousStatus} status.` });
    }

    const batch = db.batch();
    batch.update(userRef, {
      accountStatus: nextStatus,
      accountDecisionReason: reason.trim(),
      accountDecisionBy: req.user.uid,
      accountDecisionAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    const membershipAccessRef = db.collection("membershipAccess").doc(uid);
    const membershipAccessSnapshot = await membershipAccessRef.get();
    if (membershipAccessSnapshot.exists) {
      batch.update(membershipAccessRef, { accountStatus: nextStatus });
    }
    if (["rejected", "suspended"].includes(nextStatus)) {
      const publicProfileRef = db.collection("publicProfiles").doc(uid);
      const publicProfileSnapshot = await publicProfileRef.get();
      if (publicProfileSnapshot.exists) batch.update(publicProfileRef, { isPublic: false });
    }
    batch.set(db.collection("adminAuditLogs").doc(), {
      actorUid: req.user.uid,
      actorEmail: req.user.email || "",
      action: `account.${action}`,
      affectedUid: uid,
      reason: reason.trim(),
      details: { previousStatus, nextStatus },
      createdAt: FieldValue.serverTimestamp(),
    });
    batch.set(db.collection("notifications").doc(), {
      recipientId: uid,
      senderId: "system",
      type: `account_${action}`,
      message: `Your account status is now ${nextStatus}. Reason: ${reason.trim()}`,
      isRead: false,
      createdAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();
    res.json({ success: true, accountStatus: nextStatus });
  } catch (error) {
    if (error.code === "auth/user-not-found") return res.status(404).json({ success: false, message: "Account not found." });
    sendError(res, error);
  }
});

router.get("/reports", async (req, res) => {
  try {
    const snapshot = await db.collection("postReports").orderBy("createdAt", "desc").limit(100).get();
    const reports = await Promise.all(snapshot.docs.map(async (reportDoc) => {
      const report = reportDoc.data();
      const postSnapshot = await db.collection("posts").doc(report.postId).get();
      return {
        id: reportDoc.id,
        ...report,
        post: postSnapshot.exists ? { id: postSnapshot.id, ...postSnapshot.data() } : null,
      };
    }));
    res.json({ success: true, reports: reports.map(publicRecord) });
  } catch (error) {
    sendError(res, error);
  }
});

router.post("/reports/:reportId/action", async (req, res) => {
  const { action, reason } = req.body || {};
  if (!["dismiss", "remove"].includes(action) || !validReason(reason)) {
    return res.status(400).json({ success: false, message: "Choose a valid moderation action and provide a reason." });
  }

  try {
    const reportRef = db.collection("postReports").doc(req.params.reportId);
    const reportSnapshot = await reportRef.get();
    if (!reportSnapshot.exists) return res.status(404).json({ success: false, message: "Post report not found." });
    const report = reportSnapshot.data();
    if (report.moderationStatus) {
      return res.status(409).json({ success: false, message: "This report has already been reviewed." });
    }
    if (action === "remove") {
      const postRef = db.collection("posts").doc(report.postId);
      if ((await postRef.get()).exists) await db.recursiveDelete(postRef);
    }
    const batch = db.batch();
    batch.update(reportRef, {
      moderationStatus: action === "remove" ? "removed" : "dismissed",
      moderationReason: reason.trim(),
      moderatedBy: req.user.uid,
      moderatedAt: FieldValue.serverTimestamp(),
    });
    batch.set(db.collection("adminAuditLogs").doc(), {
      actorUid: req.user.uid,
      actorEmail: req.user.email || "",
      action: `content.${action}`,
      affectedUid: report.postId,
      reason: reason.trim(),
      details: { reportId: reportRef.id, reporterId: report.reporterId },
      createdAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();
    res.json({ success: true, moderationStatus: action === "remove" ? "removed" : "dismissed" });
  } catch (error) {
    sendError(res, error);
  }
});

router.get("/audit", async (req, res) => {
  try {
    const snapshot = await db.collection("adminAuditLogs").orderBy("createdAt", "desc").limit(200).get();
    res.json({ success: true, entries: snapshot.docs.map((item) => publicRecord({ id: item.id, ...item.data() })) });
  } catch (error) {
    sendError(res, error);
  }
});

module.exports = router;
