
const { auth, db } = require("../config/firebase");

// Get the currently authenticated user's details
const getCurrentUser = async (req, res) => {
  try {
    const userRecord = await auth.getUser(req.user.uid);

    const profileDoc = await db
      .collection("users")
      .doc(req.user.uid)
      .get();

    res.status(200).json({
      success: true,
      user: {
        uid: userRecord.uid,
        email: userRecord.email || null,
        displayName: userRecord.displayName || null,
        photoURL: userRecord.photoURL || null,
        profile: profileDoc.exists ? profileDoc.data() : null,
      },
    });
  } catch (error) {
    console.error("Get current user error:", error.message);

    res.status(500).json({
      success: false,
      message: "Unable to retrieve user information.",
    });
  }
};

module.exports = {
  getCurrentUser,
};
