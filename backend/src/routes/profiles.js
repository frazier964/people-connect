
const express = require("express");
const router = express.Router();

const verifyToken = require("../middleware/auth");
const requireActiveMembership = require("../middleware/membership");

const {
  updateProfile,
  getProfile,
} = require("../controllers/profileController");

router.get("/me", verifyToken, getProfile);
router.put("/me", verifyToken, requireActiveMembership, updateProfile);

module.exports = router;
