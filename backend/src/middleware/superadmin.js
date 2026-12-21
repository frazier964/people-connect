const { isSuperadmin } = require("../config/superadmin");

function requireSuperadmin(req, res, next) {
  if (!isSuperadmin(req.user)) {
    return res.status(403).json({ success: false, message: "Superadmin access is required." });
  }
  return next();
}

module.exports = requireSuperadmin;
