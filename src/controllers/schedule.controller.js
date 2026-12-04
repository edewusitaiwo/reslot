import Business from "../models/Business.js";
import Schedule from "../models/Schedule.js";
import Appointment from "../models/Appointment.js";
import catchAsync from "../utils/catchAsync.js";
import AppError from "../utils/AppError.js";

// PATCH /api/schedules/:scheduleId/booking-url
export const addBookingUrlToSchedule = catchAsync(async (req, res, next) => {
  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const { bookingUrl } = req.body;
  if (!bookingUrl || !bookingUrl.trim()) {
    return next(new AppError("Please provide a valid bookingUrl", 400));
  }

  const schedule = await Schedule.findOne({
    _id: req.params.scheduleId,
    business: business._id,
  });

  if (!schedule) {
    return next(new AppError("Schedule not found", 404));
  }

  // 1. Save the bookingUrl onto this schedule
  schedule.bookingUrl = bookingUrl.trim();
  await schedule.save();

  // 2. Immediately update all existing appointments that belong to this schedule
  const updateResult = await Appointment.updateMany(
    {
      business: business._id,
      appointmentName: schedule.appointmentName,
    },
    {
      $set: { bookingUrl: schedule.bookingUrl },
    },
  );

  res.status(200).json({
    success: true,
    data: {
      schedule,
      updatedAppointments: updateResult.modifiedCount,
    },
  });
});
