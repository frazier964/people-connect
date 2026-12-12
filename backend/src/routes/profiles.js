
const express = require("express");
const router = express.Router();

const verifyToken = require("../middleware/auth");

const {
  updateProfile,
  getProfile,
} = require("../controllers/profileController");

router.get("/me", verifyToken, getProfile);
router.put("/me", verifyToken, updateProfile);

module.exports = router;
