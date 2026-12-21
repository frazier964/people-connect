
require("dotenv").config();

const express = require("express");
const cors = require("cors");

const { firebaseApp, db } = require("./config/firebase");

const userRoutes = require("./routes/users");
const profileRoutes = require("./routes/profiles");
const paymentRoutes = require("./routes/payments");
const superadminRoutes = require("./routes/superadmin");

const app = express();

// Middleware
app.use(cors());
app.use(express.json());

// API routes
app.use("/api/users", userRoutes);
app.use("/api/profiles", profileRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/superadmin", superadminRoutes);

// Welcome route
app.get("/", (req, res) => {
  res.json({
    message: "Welcome to People Connect API",
  });
});

// Health check
app.get("/api/health", (req, res) => {
  res.json({
    status: "success",
    message: "People Connect backend is running",
    project: firebaseApp.options.projectId,
  });
});

// Firestore connection test
app.get("/api/test-firestore", async (req, res) => {
  try {
    await db.collection("system").doc("connection-test").set({
      message: "People Connect Firestore connection successful",
      testedAt: new Date(),
    });

    res.json({
      success: true,
      message: "Firestore connection successful.",
    });
  } catch (error) {
    console.error("Firestore test error:", error.message);

    res.status(500).json({
      success: false,
      message: "Firestore connection failed.",
      error: error.message,
    });
  }
});

// Start server
const PORT = process.env.PORT || 5000;

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`People Connect backend running on port ${PORT}`);
  });
}

module.exports = app;
