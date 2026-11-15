import crypto from "crypto";
import catchAsync from "../utils/catchAsync.js";
import Business from "../models/Business.js";
import CalendarConnection from "../models/CalendarConnection.js";
import AppError from "../utils/AppError.js";

export const connectCustomCalendar = catchAsync(async (req, res, next) => {
  const { platformName, accountEmail } = req.body;

  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const webhookSecret = crypto.randomBytes(24).toString("hex");

  // Construct the public webhook URL the user will paste into their booking platform
  const baseUrl =
    process.env.BASE_URL || `${req.protocol}://${req.get("host")}`;
  const webhookUrl = `${baseUrl}/api/webhooks/incoming/${business._id}`;

  // Create or update the "custom" connection for this business
  const connection = await CalendarConnection.findOneAndUpdate(
    { business: business._id, provider: "custom" },
    {
      business: business._id,
      provider: "custom",
      accountEmail: accountEmail || req.user.email,
      status: "active",
      syncMetadata: {
        platformName: platformName || "Custom Booking Platform",
        webhookUrl,
        webhookSecret,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  res.status(201).json({
    success: true,
    message:
      "Custom booking platform connected. Paste this Webhook URL into your platform settings.",
    data: {
      connectionId: connection._id,
      provider: connection.provider,
      webhookUrl,
      webhookSecret,
    },
  });
});
