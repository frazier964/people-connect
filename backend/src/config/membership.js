const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;

const MEMBERSHIP_PACKAGES = Object.freeze([
  Object.freeze({
    id: "basic",
    name: "Basic",
    amount: 300,
    durationDays: 7,
    priority: 1,
    benefits: Object.freeze([
      "Standard profile visibility",
      "Publish posts",
      "Standard feed placement",
      "Basic engagement statistics",
    ]),
  }),
  Object.freeze({
    id: "premium",
    name: "Premium",
    amount: 500,
    durationDays: 7,
    priority: 2,
    benefits: Object.freeze([
      "Everything in Basic",
      "Higher post placement priority",
      "Premium profile badge",
      "Increased profile discovery",
      "Enhanced engagement statistics",
    ]),
  }),
  Object.freeze({
    id: "vip-weekly",
    name: "VIP Weekly",
    amount: 1000,
    durationDays: 7,
    priority: 3,
    benefits: Object.freeze([
      "Everything in Premium",
      "Highest weekly feed-ranking priority",
      "VIP profile badge",
      "Featured profile opportunities",
      "Advanced engagement analytics",
      "Priority profile discovery",
    ]),
  }),
  Object.freeze({
    id: "vip-monthly",
    name: "VIP Monthly",
    amount: 2000,
    durationDays: 30,
    priority: 4,
    featured: true,
    benefits: Object.freeze([
      "Everything in VIP Weekly",
      "Highest feed-ranking priority",
      "VIP profile badge",
      "Featured profile opportunities",
      "Advanced engagement analytics",
      "Priority profile discovery",
      "Thirty days of uninterrupted membership access",
    ]),
  }),
]);

const MEMBERSHIP_PACKAGE_BY_ID = new Map(
  MEMBERSHIP_PACKAGES.map((membershipPackage) => [membershipPackage.id, membershipPackage]),
);

function packageById(packageId) {
  return MEMBERSHIP_PACKAGE_BY_ID.get(packageId) || null;
}

function membershipPeriod(packageId, startTime = Date.now()) {
  const membershipPackage = packageById(packageId);
  if (!membershipPackage) throw new Error("Unknown membership package.");
  const startAt = startTime instanceof Date ? startTime.getTime() : Number(startTime);
  if (!Number.isFinite(startAt)) throw new Error("A valid subscription start time is required.");
  return {
    startedAt: new Date(startAt),
    expiresAt: new Date(startAt + membershipPackage.durationDays * DAY_IN_MILLISECONDS),
  };
}

function subscriptionStatus(subscription, now = Date.now()) {
  const expiresAt = subscription?.expiresAt?.toMillis?.()
    ?? (subscription?.expiresAt instanceof Date ? subscription.expiresAt.getTime() : Number(subscription?.expiresAt));
  const active = subscription?.status === "active" && Number.isFinite(expiresAt) && expiresAt > now;
  return {
    status: active ? "active" : subscription?.status === "active" ? "expired" : subscription?.status || "expired",
    daysRemaining: active ? Math.ceil((expiresAt - now) / DAY_IN_MILLISECONDS) : 0,
  };
}

module.exports = {
  DAY_IN_MILLISECONDS,
  MEMBERSHIP_PACKAGES,
  membershipPeriod,
  packageById,
  subscriptionStatus,
};
