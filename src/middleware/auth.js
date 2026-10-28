import User from "../models/User.js";
import Business from "../models/Business.js";

export const protect = async (req, res, next) => {
  let token;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith("Bearer")
  ) {
    try {
      token = req.headers.authorization.split(" ")[1];

      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      const user = await User.findById(decoded.id).select("-passwordHash");

      if (!user) {
        return res.status(403).json({
          status: "error",
          message: "Not authorized, user not found",
        });
      }
      if (user.status !== "active") {
        return res.status(403).json({
          status: "error",
          message: "Account is inactive or suspended",
        });
      }

      req.user = user;

      if (user.businessId) {
        const business = await Business.findById(user.businessId);
        if (
          !business ||
          business.status === "suspended" ||
          business.status === "inactive"
        ) {
          return res.status(403).json({
            status: "error",
            message: "Associated business account is inactive or suspended",
          });
        }
        req.business = business;
      }
      next();
    } catch (error) {
      console.error("Auth middleware error:", error.message);
      return res.status(401).json({
        status: "error",
        message: "Not authorized, token failed",
      });
    }
  }

  if (!token) {
    return res.status(401).json({
      status: "error",
      message: "Not authorized, no token provided",
    });
  }
};

export const restrictTo = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role))
      return res.status(403).json({
        status: "error",
        message: "You do not have permission to perform this action",
      });
  };
  next();
};
