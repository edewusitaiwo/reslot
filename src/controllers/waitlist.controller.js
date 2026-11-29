import Waitlist from "../models/Waitlist.js";
import Business from "../models/Business.js";
import catchAsync from "../utils/catchAsync.js";
import AppError from "../utils/AppError.js";

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export const joinWaitlist = catchAsync(async (req, res, next) => {
  const { businessId, name, email, phone } = req.body;

  if (!businessId || !name || !email) {
    return next(new AppError("Business, name, and email are required", 400));
  }

  const business = await Business.findById(businessId);
  if (!business) {
    return next(new AppError("Business not found", 404));
  }

  const normalizedEmail = email.toLowerCase().trim();
  const normalizedPhone = (phone || "").trim();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + TWENTY_FOUR_HOURS_MS);

  const existingEntry = await Waitlist.findOne({
    business: business._id,
    email: normalizedEmail,
  });

  if (existingEntry) {
    existingEntry.name = name.trim();
    if (phone !== undefined) {
      existingEntry.phone = normalizedPhone;
    }
    existingEntry.status = "active";
    existingEntry.createdAt = now;
    existingEntry.expiresAt = expiresAt;
    await existingEntry.save();

    return res.status(200).json({
      success: true,
      message: "Waitlist entry updated",
      data: {
        waitlist: existingEntry,
      },
    });
  }

  const waitlistEntry = await Waitlist.create({
    business: business._id,
    name: name.trim(),
    email: normalizedEmail,
    phone: normalizedPhone,
    status: "active",
    createdAt: now,
    expiresAt,
  });

  res.status(201).json({
    success: true,
    message: "Successfully joined the waitlist",
    data: {
      waitlist: waitlistEntry,
    },
  });
});

export const getWaitlistEntries = catchAsync(async (req, res, next) => {
  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const waitlistEntries = await Waitlist.find({ business: business._id })
    .populate("client", "name email phone preferredChannel")
    .sort("-createdAt");

  res.status(200).json({
    success: true,
    results: waitlistEntries.length,
    data: {
      waitlistEntries,
    },
  });
});

export const updateWaitlistEntry = catchAsync(async (req, res, next) => {
  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const waitlistEntry = await Waitlist.findOneAndUpdate(
    { _id: req.params.id, business: business._id },
    req.body,
    { returnDocument: "after" },
  ).populate("client", "name email phone preferredChannel");

  if (!waitlistEntry) {
    return next(
      new AppError("Waitlist entry not found under this business profile", 404),
    );
  }

  res.status(200).json({
    success: true,
    message: "Waitlist entry updated successfully",
    data: {
      waitlistEntry,
    },
  });
});

export const deleteWaitlistEntry = catchAsync(async (req, res, next) => {
  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const waitlistEntry = await Waitlist.findOneAndDelete({
    _id: req.params.id,
    business: business._id,
  });

  if (!waitlistEntry) {
    return next(
      new AppError("Waitlist entry not found under this business profile", 404),
    );
  }

  res.status(200).json({
    success: true,
    message: "Waitlist entry removed successfully",
    data: null,
  });
});
