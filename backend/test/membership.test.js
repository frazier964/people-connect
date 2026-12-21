const assert = require("node:assert/strict");
const test = require("node:test");

const {
  DAY_IN_MILLISECONDS,
  MEMBERSHIP_PACKAGES,
  membershipPeriod,
  packageById,
  subscriptionStatus,
} = require("../src/config/membership");

test("membership catalogue has the four fixed offers and durations", () => {
  assert.deepEqual(
    MEMBERSHIP_PACKAGES.map(({ id, amount, durationDays }) => ({ id, amount, durationDays })),
    [
      { id: "basic", amount: 300, durationDays: 7 },
      { id: "premium", amount: 500, durationDays: 7 },
      { id: "vip-weekly", amount: 1000, durationDays: 7 },
      { id: "vip-monthly", amount: 2000, durationDays: 30 },
    ],
  );
  assert.equal(packageById("vip-monthly").featured, true);
});

test("subscription expiry uses the selected package duration from server time", () => {
  const paymentConfirmedAt = Date.UTC(2026, 11, 21, 8, 0, 0);
  for (const membershipPackage of MEMBERSHIP_PACKAGES) {
    const period = membershipPeriod(membershipPackage.id, paymentConfirmedAt);
    assert.equal(period.startedAt.getTime(), paymentConfirmedAt);
    assert.equal(
      period.expiresAt.getTime() - period.startedAt.getTime(),
      membershipPackage.durationDays * DAY_IN_MILLISECONDS,
      `${membershipPackage.name} should expire after ${membershipPackage.durationDays} days`,
    );
  }
});

test("VIP Monthly has exactly thirty days, including across month boundaries", () => {
  const paymentConfirmedAt = Date.UTC(2026, 0, 31, 23, 45, 0);
  const period = membershipPeriod("vip-monthly", paymentConfirmedAt);
  assert.equal(period.expiresAt.getTime(), paymentConfirmedAt + 30 * DAY_IN_MILLISECONDS);
  assert.equal(period.expiresAt.toISOString(), "2026-03-02T23:45:00.000Z");
});

test("access is active only before the persisted expiry and never auto-renews", () => {
  const expiresAt = Date.UTC(2026, 0, 8);
  const subscription = { status: "active", expiresAt: { toMillis: () => expiresAt } };
  assert.equal(subscriptionStatus(subscription, expiresAt - 1).status, "active");
  assert.equal(subscriptionStatus(subscription, expiresAt).status, "expired");
  assert.equal(subscriptionStatus(subscription, expiresAt + 1).daysRemaining, 0);
  assert.equal(subscriptionStatus({ ...subscription, status: "pending" }, expiresAt - 1).status, "pending");
});

test("package changes use the newly selected term and invalid packages fail explicitly", () => {
  const paymentConfirmedAt = Date.UTC(2026, 5, 1);
  assert.equal(
    membershipPeriod("vip-weekly", paymentConfirmedAt).expiresAt.getTime() - paymentConfirmedAt,
    7 * DAY_IN_MILLISECONDS,
  );
  assert.equal(
    membershipPeriod("vip-monthly", paymentConfirmedAt).expiresAt.getTime() - paymentConfirmedAt,
    30 * DAY_IN_MILLISECONDS,
  );
  assert.throws(() => membershipPeriod("unknown", paymentConfirmedAt), /Unknown membership package/);
});
