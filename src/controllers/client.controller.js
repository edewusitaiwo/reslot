import Client from "../models/Client.js";
import Business from "../models/Business.js";
import catchAsync from "../utils/catchAsync.js";
import AppError from "../utils/AppError.js";

export const createClient = catchAsync(async (req, res, next) => {
  const { name, email, phone, preferredChannel, notes } = req.body;

  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(
      new AppError(
        "No business profile found for this user. Please register a business first.",
        404,
      ),
    );
  }

  if (!email && !phone) {
    return next(
      new AppError(
        "Please provide at least an email or a phone number for the client",
        400,
      ),
    );
  }

  const client = await Client.create({
    name,
    email: email || undefined,
    phone: phone || undefined,
    preferredChannel: preferredChannel || "sms",
    notes,
    business: business._id,
  });

  res.status(201).json({
    success: true,
    message: "Client added successfully",
    data: {
      client,
    },
  });
});

export const getClients = catchAsync(async (req, res, next) => {
  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const clients = await Client.find({ business: business._id }).sort(
    "-createdAt",
  );

  res.status(200).json({
    success: true,
    results: clients.length,
    data: {
      clients,
    },
  });
});

export const getClientById = catchAsync(async (req, res, next) => {
  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const client = await Client.findOne({
    _id: req.params.id,
    business: business._id,
  });
  if (!client) {
    return next(
      new AppError("Client not found under this business profile", 404),
    );
  }

  res.status(200).json({
    success: true,
    data: {
      client,
    },
  });
});

export const updateClient = catchAsync(async (req, res, next) => {
  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const client = await Client.findOneAndUpdate(
    { _id: req.params.id, business: business._id },
    req.body,
    { returnDocument: "after" },
  );

  if (!client) {
    return next(
      new AppError("Client not found under this business profile", 404),
    );
  }

  res.status(200).json({
    success: true,
    message: "Client updated successfully",
    data: {
      client,
    },
  });
});

export const deleteClient = catchAsync(async (req, res, next) => {
  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const client = await Client.findOneAndDelete({
    _id: req.params.id,
    business: business._id,
  });

  if (!client) {
    return next(
      new AppError("Client not found under this business profile", 404),
    );
  }

  res.status(200).json({
    success: true,
    message: "Client deleted successfully",
    data: null,
  });
});
