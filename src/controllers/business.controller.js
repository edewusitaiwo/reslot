import Business from "../models/Business.js";
import catchAsync from "../utils/catchAsync.js";
import AppError from "../utils/AppError.js";

export const registerBusiness = catchAsync(async (req, res, next) => {
  const { name, businessType, email, phone, address, timezone } = req.body;

  const existingBusiness = await Business.findOne({ owner: req.user._id });
  if (existingBusiness) {
    return next(
      new AppError("User already owns a registered business profile", 400),
    );
  }

  const business = await Business.create({
    name,
    businessType,
    email,
    phone,
    address,
    timezone: timezone,
    owner: req.user._id,
  });

  res.status(201).json({
    success: true,
    message: "Business profile registered successfully",
    data: {
      business,
    },
  });
});
