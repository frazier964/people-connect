
const { db, FieldValue } = require("../config/firebase");

// Create or update the user's personal profile
const updateProfile = async (req, res) => {
  try {
    const uid = req.user.uid;

    const {
      displayName,
      username,
      bio,
      location,
      photoURL,
    } = req.body;

    const allowedFields = {
      displayName,
      username,
      bio,
      location,
      photoURL,
    };

    const profileData = Object.fromEntries(
      Object.entries(allowedFields).filter(
        ([, value]) => value !== undefined
      )
    );

    if (Object.keys(profileData).length === 0) {
      return res.status(400).json({
        success: false,
        message: "Provide at least one profile field to update.",
      });
    }

    profileData.updatedAt =
      FieldValue.serverTimestamp();

    await db.collection("users").doc(uid).set(
      profileData,
      { merge: true }
    );

    res.status(200).json({
      success: true,
      message: "Profile updated successfully.",
    });
  } catch (error) {
    console.error("Profile update error:", error.message);

    res.status(500).json({
      success: false,
      message: "Unable to update profile.",
    });
  }
};

// Get the user's personal profile
const getProfile = async (req, res) => {
  try {
    const uid = req.user.uid;

    const profileDoc = await db
      .collection("users")
      .doc(uid)
      .get();

    if (!profileDoc.exists) {
      return res.status(404).json({
        success: false,
        message: "Profile not found.",
      });
    }

    res.status(200).json({
      success: true,
      profile: profileDoc.data(),
    });
  } catch (error) {
    console.error("Profile retrieval error:", error.message);

    res.status(500).json({
      success: false,
      message: "Unable to retrieve profile.",
    });
  }
};

module.exports = {
  updateProfile,
  getProfile,
};

