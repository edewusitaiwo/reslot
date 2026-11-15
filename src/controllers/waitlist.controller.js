import Waitlist from "../models/Waitlist.js";
import Client from "../models/Client.js";
import Business from "../models/Business.js";
import catchAsync from "../utils/catchAsync.js";
import AppError from "../utils/AppError.js";

export const addToWaitlist = catchAsync(async (req, res, next) => {
  const {
    client: clientId,
    serviceName,
    preferredDays,
    preferredTime,
    availability,
    notes,
    expiresAt,
  } = req.body;

  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const clientExists = await Client.findOne({
    _id: clientId,
    business: business._id,
  });
  if (!clientExists) {
    return next(
      new AppError("Client not found under this business profile", 404),
    );
  }

  const waitlistEntry = await Waitlist.create({
    business: business._id,
    client: clientId,
    serviceName,
    preferredDays,
    preferredTime,
    availability,
    notes,
    expiresAt,
  });

  res.status(201).json({
    success: true,
    message: "Client added to waitlist successfully",
    data: {
      waitlistEntry,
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
