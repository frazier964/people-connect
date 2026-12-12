
const express = require("express");
const router = express.Router();

const verifyToken = require("../middleware/auth");
const { getCurrentUser } = require("../controllers/userController");

// Protected route
router.get("/me", verifyToken, getCurrentUser);

module.exports = router;
