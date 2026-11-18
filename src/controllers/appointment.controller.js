import Appointment from "../models/Appointment.js";
import Client from "../models/Client.js";
import Business from "../models/Business.js";
import catchAsync from "../utils/catchAsync.js";
import AppError from "../utils/AppError.js";
import {
  syncAppointmentToActiveProvider,
  updateAppointmentOnActiveProvider,
  deleteAppointmentFromActiveProvider,
} from "../services/calendarSyncManager.service.js";
import { handleAppointmentCancellation } from "../services/recoveryEngine.service.js";

export const createAppointment = catchAsync(async (req, res, next) => {
  const {
    client: clientId,
    serviceName,
    startTime,
    endTime,
    source,
    externalEventId,
    notes,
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

  const appointment = await Appointment.create({
    business: business._id,
    client: clientId,
    serviceName,
    startTime,
    endTime,
    source: source || "manual",
    externalEventId,
    notes,
  });

  try {
    const googleEventId = await syncAppointmentToActiveProvider(business._id, {
      title: `Appointment: ${serviceName}`,
      customerName: clientExists.name,
      customerPhone: clientExists.phone,
      serviceName,
      startTime,
      endTime,
      notes,
    });

    if (googleEventId) {
      appointment.googleEventId = googleEventId;
      await appointment.save();
    }
  } catch (syncError) {
    console.error("Google Calendar background sync failed:", syncError.message);
  }

  res.status(201).json({
    success: true,
    message: "Appointment booked successfully",
    data: {
      appointment,
    },
  });
});

export const updateAppointment = catchAsync(async (req, res, next) => {
  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const appointment = await Appointment.findOne({
    _id: req.params.id,
    business: business._id,
  });

  if (!appointment) {
    return next(
      new AppError("Appointment not found under this business profile", 404),
    );
  }

  Object.assign(appointment, req.body);
  await appointment.save();

  await appointment.populate("client", "name email phone preferredChannel");

  if (appointment.googleEventId && appointment.status !== "cancelled") {
    try {
      await updateAppointment(business._id, appointment.googleEventId, {
        title: `Appointment: ${appointment.serviceName}`,
        customerPhone: appointment.client?.phone || "N/A",
        serviceName: appointment.serviceName,
        startTime: appointment.startTime,
        endTime: appointment.endTime,
        notes: appointment.notes,
      });
    } catch (syncError) {
      console.error("Google Calendar update sync failed:", syncError.message);
    }
  }

  res.status(200).json({
    success: true,
    message: "Appointment updated successfully",
    data: {
      appointment,
    },
  });
});

export const cancelAppointment = catchAsync(async (req, res, next) => {
  const { notes } = req.body;
  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const appointment = await Appointment.findOne({
    _id: req.params.id,
    business: business._id,
  }).populate("client", "name email phone preferredChannel");

  if (!appointment) {
    return next(
      new AppError("Appointment not found under this business profile", 404),
    );
  }

  if (appointment.status === "cancelled") {
    return next(new AppError("This appointment is already cancelled", 400));
  }

  appointment.status = "cancelled";
  if (notes) appointment.notes = notes;

  if (appointment.googleEventId) {
    try {
      await deleteAppointmentFromActiveProvider(
        business._id,
        appointment.googleEventId,
      );
      appointment.googleEventId = null;
    } catch (syncError) {
      console.error("Google Calendar delete sync failed:", syncError.message);
    }
  }

  await appointment.save();

  // Trigger the Appointment Recovery Engine safely
  let recoveryRecord = null;
  try {
    recoveryRecord = await handleAppointmentCancellation(
      appointment._id,
      business._id,
    );
  } catch (recoveryErr) {
    console.error("Recovery engine trigger failed:", recoveryErr.message);
  }

  res.status(200).json({
    success: true,
    message: "Appointment cancelled successfully. Recovery engine triggered.",
    data: {
      appointment,
      recovery: recoveryRecord
        ? {
            id: recoveryRecord._id,
            status: recoveryRecord.status,
            eligibleCandidatesCount: recoveryRecord.eligibleCandidates.length,
          }
        : null,
    },
  });
});

export const getAppointments = catchAsync(async (req, res, next) => {
  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const filter = { business: business._id };
  if (req.query.status) filter.status = req.query.status;
  if (req.query.client) filter.client = req.query.client;

  const appointments = await Appointment.find(filter)
    .populate("client", "name email phone preferredChannel")
    .sort("startTime");

  res.status(200).json({
    success: true,
    results: appointments.length,
    data: {
      appointments,
    },
  });
});

export const getAppointmentById = catchAsync(async (req, res, next) => {
  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const appointment = await Appointment.findOne({
    _id: req.params.id,
    business: business._id,
  }).populate("client", "name email phone preferredChannel");

  if (!appointment) {
    return next(
      new AppError("Appointment not found under this business profile", 404),
    );
  }

  res.status(200).json({
    success: true,
    data: {
      appointment,
    },
  });
});
