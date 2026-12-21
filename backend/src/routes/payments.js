const express = require("express");
const { FieldValue, Timestamp } = require("firebase-admin/firestore");

const verifyToken = require("../middleware/auth");
const requireSuperadmin = require("../middleware/superadmin");
const requireApprovedAccount = require("../middleware/approvedAccount");
const { db } = require("../config/firebase");
const { isSuperadmin } = require("../config/superadmin");
const { accountApprovalStatus } = require("../config/accountApproval");
const {
  MEMBERSHIP_PACKAGES,
  membershipPeriod,
  packageById,
  subscriptionStatus,
} = require("../config/membership");

const router = express.Router();

function paymentNumber() {
  const number = process.env.MPESA_PAYMENT_NUMBER?.trim();
  return number && /^(?:\+254|0)[17]\d{8}$/.test(number) ? number : null;
}

function requirePaymentNumber(req, res, next) {
  if (!paymentNumber()) {
    return res.status(503).json({
      success: false,
      message: "M-Pesa payments are not configured. Contact the administrator.",
    });
  }
  next();
}

function requireVerifiedEmail(req, res, next) {
  if (req.user.email_verified !== true) {
    return res.status(403).json({
      success: false,
      message: "Verify your email before managing a membership payment.",
    });
  }
  next();
}

function normalizeTransactionReference(value) {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

function validTransactionReference(value) {
  return /^[A-Z0-9]{6,20}$/.test(value);
}

function isoDate(value) {
  const date = value?.toDate?.() || (value instanceof Date ? value : null);
  return date ? date.toISOString() : null;
}

function publicRecord(record) {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [
    key,
    value?.toDate ? isoDate(value) : value,
  ]));
}

function errorResponse(res, error) {
  if (error.status) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  console.error("M-Pesa payment request failed:", error.message);
  return res.status(500).json({ success: false, message: "Unable to process the payment request." });
}

router.get("/config", requirePaymentNumber, (req, res) => {
  res.json({
    success: true,
    destination: paymentNumber(),
    method: "manual_phone_transfer",
    packages: MEMBERSHIP_PACKAGES,
  });
});

router.get("/me", verifyToken, requireVerifiedEmail, async (req, res) => {
  try {
    const [subscriptionSnapshot, requestsSnapshot, profileSnapshot] = await Promise.all([
      db.collection("subscriptions").doc(req.user.uid).get(),
      db.collection("paymentRequests").where("userId", "==", req.user.uid).get(),
      db.collection("users").doc(req.user.uid).get(),
    ]);
    const requests = requestsSnapshot.docs
      .map((item) => ({ id: item.id, ...item.data() }))
      .sort((left, right) => (right.createdAt?.toMillis?.() || 0) - (left.createdAt?.toMillis?.() || 0));
    const rawSubscription = subscriptionSnapshot.exists ? subscriptionSnapshot.data() : null;
    const currentStatus = rawSubscription ? subscriptionStatus(rawSubscription) : null;
    const subscription = rawSubscription
      ? { ...publicRecord(rawSubscription), ...currentStatus }
      : null;
    res.json({
      success: true,
      isAdmin: isSuperadmin(req.user),
      accountStatus: profileSnapshot.exists ? accountApprovalStatus(profileSnapshot.data()) : "pending",
      accountDecisionReason: profileSnapshot.data()?.accountDecisionReason || "",
      subscription,
      requests: requests.map(publicRecord),
    });
  } catch (error) {
    errorResponse(res, error);
  }
});

router.post("/requests", verifyToken, requireVerifiedEmail, requireApprovedAccount, requirePaymentNumber, async (req, res) => {
  const packageDetails = packageById(req.body?.packageId);
  const transactionReference = normalizeTransactionReference(req.body?.transactionReference);
  if (!packageDetails) {
    return res.status(400).json({ success: false, message: "Choose a valid membership package." });
  }
  if (!validTransactionReference(transactionReference)) {
    return res.status(400).json({ success: false, message: "Enter a valid M-Pesa transaction reference." });
  }

  try {
    const requestRef = db.collection("paymentRequests").doc();
    await requestRef.set({
      userId: req.user.uid,
      userEmail: req.user.email || "",
      packageId: packageDetails.id,
      packageName: packageDetails.name,
      amount: packageDetails.amount,
      durationDays: packageDetails.durationDays,
      currency: "KES",
      destination: paymentNumber(),
      paymentMethod: "manual_phone_transfer",
      submittedTransactionReference: transactionReference,
      status: "payment_verification_pending",
      paymentStatus: "unverified",
      membershipStatus: "pending",
      createdAt: FieldValue.serverTimestamp(),
    });
    res.status(201).json({
      success: true,
      request: { id: requestRef.id, status: "payment_verification_pending", packageId: packageDetails.id },
    });
  } catch (error) {
    errorResponse(res, error);
  }
});

router.get("/admin/requests", verifyToken, requireVerifiedEmail, requireSuperadmin, async (req, res) => {
  try {
    const snapshot = await db.collection("paymentRequests")
      .where("status", "in", ["payment_verification_pending", "awaiting_superadmin_approval", "refund_pending"])
      .get();
    const requests = snapshot.docs
      .map((item) => ({ id: item.id, ...item.data() }))
      .sort((left, right) => {
        const order = { payment_verification_pending: 0, awaiting_superadmin_approval: 1, refund_pending: 2 };
        return order[left.status] - order[right.status]
          || (left.createdAt?.toMillis?.() || 0) - (right.createdAt?.toMillis?.() || 0);
      });
    res.json({ success: true, requests: requests.map(publicRecord) });
  } catch (error) {
    errorResponse(res, error);
  }
});

router.post("/admin/requests/:requestId/verify", verifyToken, requireVerifiedEmail, requireSuperadmin, async (req, res) => {
  const transactionReference = normalizeTransactionReference(req.body?.transactionReference);
  const confirmedAmount = Number(req.body?.confirmedAmount);
  if (!validTransactionReference(transactionReference)) {
    return res.status(400).json({ success: false, message: "Enter the transaction reference verified in M-Pesa." });
  }

  try {
    const requestRef = db.collection("paymentRequests").doc(req.params.requestId);
    await db.runTransaction(async (transaction) => {
      const requestSnapshot = await transaction.get(requestRef);
      if (!requestSnapshot.exists) {
        const error = new Error("Payment request not found.");
        error.status = 404;
        throw error;
      }
      const paymentRequest = requestSnapshot.data();
      if (paymentRequest.status !== "payment_verification_pending") {
        const error = new Error("This payment is not awaiting verification.");
        error.status = 409;
        throw error;
      }
      const membershipPackage = packageById(paymentRequest.packageId);
      if (!membershipPackage || confirmedAmount !== paymentRequest.amount || paymentRequest.amount !== membershipPackage.amount) {
        const error = new Error("The confirmed amount does not match the selected package.");
        error.status = 400;
        throw error;
      }

      const referenceRef = db.collection("mpesaPaymentReferences").doc(transactionReference);
      const userRef = db.collection("users").doc(paymentRequest.userId);
      const [referenceSnapshot, userSnapshot] = await Promise.all([
        transaction.get(referenceRef),
        transaction.get(userRef),
      ]);
      if (referenceSnapshot.exists) {
        const error = new Error("This M-Pesa transaction reference has already been used.");
        error.status = 409;
        throw error;
      }
      if (!userSnapshot.exists) {
        const error = new Error("The member account no longer exists.");
        error.status = 404;
        throw error;
      }

      if (accountApprovalStatus(userSnapshot.data()) !== "approved") {
        const error = new Error("The account must be approved before membership activation.");
        error.status = 403;
        throw error;
      }

      const verifiedAt = Timestamp.now();
      transaction.create(referenceRef, {
        requestId: requestRef.id,
        userId: paymentRequest.userId,
        verifiedBy: req.user.uid,
        verifiedAt,
      });
      transaction.update(requestRef, {
        status: "awaiting_superadmin_approval",
        paymentStatus: "verified",
        membershipStatus: "awaiting_superadmin_approval",
        verifiedTransactionReference: transactionReference,
        confirmedAmount,
        verifiedAt,
        verifiedBy: req.user.uid,
        confirmationMethod: "superadmin_verified_m_pesa_account",
      });
      transaction.create(db.collection("notifications").doc(`payment-verified-${requestRef.id}`), {
        recipientId: paymentRequest.userId,
        senderId: "system",
        type: "payment_verified",
        message: "Your payment was verified and is awaiting Superadmin membership approval.",
        isRead: false,
        createdAt: verifiedAt,
      });
      transaction.create(db.collection("adminAuditLogs").doc(), {
        actorUid: req.user.uid,
        actorEmail: req.user.email || "",
        action: "payment.verify",
        affectedUid: paymentRequest.userId,
        reason: "Payment independently matched in the official M-Pesa account.",
        details: { requestId: requestRef.id, reference: transactionReference, amount: confirmedAmount },
        createdAt: verifiedAt,
      });
    });
    res.json({ success: true, message: "Payment verified; membership approval is still required." });
  } catch (error) {
    errorResponse(res, error);
  }
});

router.post("/admin/requests/:requestId/approve", verifyToken, requireVerifiedEmail, requireSuperadmin, async (req, res) => {
  try {
    const requestRef = db.collection("paymentRequests").doc(req.params.requestId);
    await db.runTransaction(async (transaction) => {
      const requestSnapshot = await transaction.get(requestRef);
      if (!requestSnapshot.exists) throw Object.assign(new Error("Payment request not found."), { status: 404 });
      const paymentRequest = requestSnapshot.data();
      if (paymentRequest.status !== "awaiting_superadmin_approval" || paymentRequest.paymentStatus !== "verified") {
        throw Object.assign(new Error("Verify the payment before approving membership."), { status: 409 });
      }
      const membershipPackage = packageById(paymentRequest.packageId);
      const userRef = db.collection("users").doc(paymentRequest.userId);
      const publicProfileRef = db.collection("publicProfiles").doc(paymentRequest.userId);
      const membershipAccessRef = db.collection("membershipAccess").doc(paymentRequest.userId);
      const [userSnapshot, publicProfileSnapshot] = await Promise.all([
        transaction.get(userRef),
        transaction.get(publicProfileRef),
      ]);
      if (!membershipPackage || !userSnapshot.exists) {
        throw Object.assign(new Error("The package or member account no longer exists."), { status: 404 });
      }
      if (accountApprovalStatus(userSnapshot.data()) !== "approved") {
        throw Object.assign(new Error("The account must remain approved before membership activation."), { status: 403 });
      }

      const approvedAt = Timestamp.now();
      const period = membershipPeriod(membershipPackage.id, approvedAt.toMillis());
      transaction.update(requestRef, {
        status: "approved",
        membershipStatus: "active",
        reviewedAt: approvedAt,
        reviewedBy: req.user.uid,
        approvedAt,
        subscriptionStartedAt: Timestamp.fromDate(period.startedAt),
        subscriptionExpiresAt: Timestamp.fromDate(period.expiresAt),
      });
      transaction.set(db.collection("subscriptions").doc(paymentRequest.userId), {
        userId: paymentRequest.userId,
        packageId: paymentRequest.packageId,
        packageName: paymentRequest.packageName,
        amount: paymentRequest.amount,
        durationDays: membershipPackage.durationDays,
        currency: paymentRequest.currency,
        paymentRequestId: requestRef.id,
        transactionReference: paymentRequest.verifiedTransactionReference,
        status: "active",
        approvedBy: req.user.uid,
        startedAt: Timestamp.fromDate(period.startedAt),
        expiresAt: Timestamp.fromDate(period.expiresAt),
        approvedAt,
      });
      transaction.set(membershipAccessRef, {
        status: "active",
        accountStatus: "approved",
        packageId: paymentRequest.packageId,
        expiresAt: Timestamp.fromDate(period.expiresAt),
      });
      transaction.update(userRef, {
        membershipPackageId: paymentRequest.packageId,
        membershipPackageName: paymentRequest.packageName,
        membershipExpiresAt: Timestamp.fromDate(period.expiresAt),
      });
      if (publicProfileSnapshot.exists) {
        transaction.set(publicProfileRef, {
          ...publicProfileSnapshot.data(),
          membershipPackageId: paymentRequest.packageId,
          membershipPackageName: paymentRequest.packageName,
          membershipExpiresAt: Timestamp.fromDate(period.expiresAt),
        });
      }
      transaction.create(db.collection("notifications").doc(`membership-approved-${requestRef.id}`), {
        recipientId: paymentRequest.userId,
        senderId: "system",
        type: "membership_activated",
        message: `Your ${paymentRequest.packageName} membership is active until ${period.expiresAt.toISOString()}.`,
        isRead: false,
        createdAt: approvedAt,
      });
      transaction.create(db.collection("adminAuditLogs").doc(), {
        actorUid: req.user.uid,
        actorEmail: req.user.email || "",
        action: "membership.activate",
        affectedUid: paymentRequest.userId,
        reason: "Membership approved after independent payment verification.",
        details: { requestId: requestRef.id, packageId: paymentRequest.packageId },
        createdAt: approvedAt,
      });
    });
    res.json({ success: true, message: "Membership activated after separate payment verification and approval." });
  } catch (error) {
    errorResponse(res, error);
  }
});

router.post("/admin/requests/:requestId/reject", verifyToken, requireVerifiedEmail, requireSuperadmin, async (req, res) => {
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  if (!reason || reason.length > 500) {
    return res.status(400).json({ success: false, message: "Provide a rejection reason of up to 500 characters." });
  }
  try {
    const requestRef = db.collection("paymentRequests").doc(req.params.requestId);
    await db.runTransaction(async (transaction) => {
      const requestSnapshot = await transaction.get(requestRef);
      if (!requestSnapshot.exists) {
        const error = new Error("Payment request not found.");
        error.status = 404;
        throw error;
      }
      const paymentRequest = requestSnapshot.data();
      if (!["payment_verification_pending", "awaiting_superadmin_approval"].includes(paymentRequest.status)) {
        throw Object.assign(new Error("This payment request cannot be rejected in its current state."), { status: 409 });
      }
      const paymentVerified = paymentRequest.paymentStatus === "verified";
      const reviewedAt = Timestamp.now();
      transaction.update(requestRef, {
        status: paymentVerified ? "refund_pending" : "rejected",
        membershipStatus: "rejected",
        refundStatus: paymentVerified ? "pending" : "not_required",
        rejectionReason: reason,
        reviewedBy: req.user.uid,
        reviewedAt,
      });
      transaction.create(db.collection("notifications").doc(`membership-rejected-${requestRef.id}`), {
        recipientId: paymentRequest.userId,
        senderId: "system",
        type: paymentVerified ? "refund_pending" : "membership_rejected",
        message: paymentVerified
          ? `Your membership request was rejected. Refund resolution is pending. Reason: ${reason}`
          : `Your membership request was rejected. Reason: ${reason}`,
        isRead: false,
        createdAt: reviewedAt,
      });
      transaction.create(db.collection("adminAuditLogs").doc(), {
        actorUid: req.user.uid,
        actorEmail: req.user.email || "",
        action: "membership.reject",
        affectedUid: paymentRequest.userId,
        reason,
        details: { requestId: requestRef.id, refundStatus: paymentVerified ? "pending" : "not_required" },
        createdAt: reviewedAt,
      });
    });
    res.json({ success: true, message: "Membership request rejected and its payment resolution recorded." });
  } catch (error) {
    errorResponse(res, error);
  }
});

router.post("/admin/requests/:requestId/refund-resolution", verifyToken, requireVerifiedEmail, requireSuperadmin, async (req, res) => {
  const resolution = req.body?.resolution;
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  if (!["refunded", "resolved_without_refund"].includes(resolution) || !reason || reason.length > 500) {
    return res.status(400).json({ success: false, message: "Choose a refund resolution and provide a reason." });
  }
  try {
    const requestRef = db.collection("paymentRequests").doc(req.params.requestId);
    await db.runTransaction(async (transaction) => {
      const requestSnapshot = await transaction.get(requestRef);
      if (!requestSnapshot.exists) throw Object.assign(new Error("Payment request not found."), { status: 404 });
      const paymentRequest = requestSnapshot.data();
      if (paymentRequest.status !== "refund_pending") {
        throw Object.assign(new Error("This request is not awaiting refund resolution."), { status: 409 });
      }
      const resolvedAt = Timestamp.now();
      transaction.update(requestRef, {
        status: "rejected",
        refundStatus: resolution,
        refundResolutionReason: reason,
        refundResolvedBy: req.user.uid,
        refundResolvedAt: resolvedAt,
      });
      transaction.create(db.collection("notifications").doc(`refund-resolved-${requestRef.id}`), {
        recipientId: paymentRequest.userId,
        senderId: "system",
        type: "refund_resolved",
        message: `Your payment resolution was recorded as ${resolution}. Reason: ${reason}`,
        isRead: false,
        createdAt: resolvedAt,
      });
      transaction.create(db.collection("adminAuditLogs").doc(), {
        actorUid: req.user.uid,
        actorEmail: req.user.email || "",
        action: "payment.refund_resolution",
        affectedUid: paymentRequest.userId,
        reason,
        details: { requestId: requestRef.id, resolution },
        createdAt: resolvedAt,
      });
    });
    res.json({ success: true, message: "Payment resolution recorded." });
  } catch (error) {
    errorResponse(res, error);
  }
});

router.get("/admin/report", verifyToken, requireVerifiedEmail, requireSuperadmin, async (req, res) => {
  const packageFilter = req.query.packageId || "all";
  if (packageFilter !== "all" && !packageById(packageFilter)) {
    return res.status(400).json({ success: false, message: "Choose a valid package filter." });
  }

  try {
    const [subscriptionsSnapshot, paymentsSnapshot] = await Promise.all([
      db.collection("subscriptions").get(),
      db.collection("paymentRequests").get(),
    ]);
    const now = Date.now();
    const currentSubscriptions = subscriptionsSnapshot.docs
      .map((item) => ({ id: item.id, ...item.data() }))
    const payments = paymentsSnapshot.docs
      .map((item) => ({ id: item.id, ...item.data() }))
      .filter((item) => packageFilter === "all" || item.packageId === packageFilter)
      .sort((left, right) => (right.createdAt?.toMillis?.() || 0) - (left.createdAt?.toMillis?.() || 0));
    const currentByUser = new Map(currentSubscriptions.map((item) => [item.userId, item]));
    const approvedPayments = paymentsSnapshot.docs
      .map((item) => ({ id: item.id, ...item.data() }))
      .filter((item) => item.status === "approved" && (packageFilter === "all" || item.packageId === packageFilter));
    const historicalSubscriptions = approvedPayments.map((payment) => {
      const current = currentByUser.get(payment.userId);
      const isCurrent = current?.paymentRequestId === payment.id;
      const expiresAt = payment.subscriptionExpiresAt;
      const expiryMillis = expiresAt?.toMillis?.() || 0;
      const status = isCurrent
        ? subscriptionStatus(current, now).status
        : expiryMillis <= now ? "expired" : "replaced";
      return {
        id: payment.id,
        userId: payment.userId,
        packageId: payment.packageId,
        packageName: payment.packageName,
        amount: payment.amount,
        durationDays: payment.durationDays,
        transactionReference: payment.verifiedTransactionReference,
        startedAt: payment.subscriptionStartedAt,
        expiresAt,
        status,
      };
    });
    const currentWithoutHistory = currentSubscriptions
      .filter((item) => !item.paymentRequestId)
      .filter((item) => packageFilter === "all" || item.packageId === packageFilter)
      .map((item) => ({ ...item, ...subscriptionStatus(item, now) }));
    const subscriptions = [...historicalSubscriptions, ...currentWithoutHistory];
    const currentMonthStart = new Date();
    currentMonthStart.setUTCDate(1);
    currentMonthStart.setUTCHours(0, 0, 0, 0);
    const monthlyRevenue = payments.reduce((total, payment) => {
      const reviewedAt = payment.reviewedAt?.toMillis?.() || 0;
      return payment.status === "approved" && reviewedAt >= currentMonthStart.getTime()
        ? total + payment.confirmedAmount
        : total;
    }, 0);
    const userIds = [...new Set(subscriptions.map((item) => item.userId))];
    const userProfiles = await Promise.all(userIds.map((uid) => db.collection("users").doc(uid).get()));
    const userProfileById = new Map(userIds.map((uid, index) => [uid, userProfiles[index].data()]));
    const subscribers = subscriptions.map((item) => ({
      ...publicRecord(item),
      userEmail: userProfileById.get(item.userId)?.email || "",
      fullName: userProfileById.get(item.userId)?.fullName || "",
    }));
    res.json({
      success: true,
      packageFilter,
      monthlyRevenue,
      subscriptions: subscribers,
      payments: payments.map(publicRecord),
    });
  } catch (error) {
    errorResponse(res, error);
  }
});

router.get("/feed-memberships", async (req, res) => {
  const userIds = typeof req.query.uids === "string" ? [...new Set(req.query.uids.split(","))] : [];
  if (!userIds.length || userIds.length > 30 || userIds.some((uid) => !/^[A-Za-z0-9_-]{1,128}$/.test(uid))) {
    return res.status(400).json({ success: false, message: "Provide up to 30 valid user IDs." });
  }

  try {
    const snapshots = await Promise.all(userIds.map((uid) => db.collection("subscriptions").doc(uid).get()));
    const memberships = snapshots.flatMap((snapshot) => {
      if (!snapshot.exists) return [];
      const subscription = snapshot.data();
      const status = subscriptionStatus(subscription);
      if (status.status !== "active") return [];
      const membershipPackage = packageById(subscription.packageId);
      if (!membershipPackage) return [];
      return [{
        userId: subscription.userId,
        packageId: membershipPackage.id,
        packageName: membershipPackage.name,
        priority: membershipPackage.priority,
      }];
    });
    res.json({ success: true, memberships });
  } catch (error) {
    errorResponse(res, error);
  }
});

module.exports = router;
