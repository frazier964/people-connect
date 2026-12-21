require("dotenv").config();

const { auth } = require("../src/config/firebase");
const { OFFICIAL_SUPERADMIN_EMAIL } = require("../src/config/superadmin");

async function findExistingSuperadmins() {
  const userIds = [];
  let pageToken;
  do {
    const page = await auth.listUsers(1000, pageToken);
    for (const user of page.users) {
      if (user.customClaims?.role === "superadmin") userIds.push(user.uid);
    }
    pageToken = page.pageToken;
  } while (pageToken);
  return userIds;
}

async function provisionSuperadmin() {
  const configuredUid = process.env.SUPERADMIN_UID?.trim();
  if (!configuredUid) {
    throw new Error("Set SUPERADMIN_UID to the verified official Firebase account UID before provisioning.");
  }

  const user = await auth.getUserByEmail(OFFICIAL_SUPERADMIN_EMAIL);
  if (user.uid !== configuredUid) {
    throw new Error("SUPERADMIN_UID does not match the official Superadmin email account.");
  }
  if (!user.emailVerified) {
    throw new Error("Verify the official Superadmin email before provisioning its role.");
  }

  const existingSuperadmins = await findExistingSuperadmins();
  if (existingSuperadmins.some((uid) => uid !== user.uid)) {
    throw new Error("Another Firebase account already has the Superadmin claim. Resolve it before provisioning.");
  }

  await auth.setCustomUserClaims(user.uid, {
    ...user.customClaims,
    role: "superadmin",
  });
  await auth.revokeRefreshTokens(user.uid);
  console.log("The official Superadmin role was provisioned. The account must sign in again to refresh its claims.");
}

provisionSuperadmin().catch((error) => {
  console.error(`Superadmin provisioning failed: ${error.message}`);
  process.exitCode = 1;
});
