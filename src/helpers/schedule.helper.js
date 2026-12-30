import Appointment from "../models/Appointment.js";
import Schedule from "../models/Schedule.js";

/**
 * Checks whether a specific business schedule is fully booked within [windowStart, windowEnd].
 * Uses Schedule.durationMinutes and Appointment status === "booked".
 */
export const isScheduleFullyBooked = async ({
  businessId,
  scheduleId,
  windowStart,
  windowEnd,
}) => {
  const schedule = await Schedule.findOne({
    _id: scheduleId,
    business: businessId,
    isActive: true,
  }).lean();

  if (!schedule) {
    throw new Error("Active schedule not found for this business");
  }

  const slotMinutes = schedule.durationMinutes || 30;
  const minMs = slotMinutes * 60 * 1000;

  const appointments = await Appointment.find({
    business: businessId,
    appointmentName: schedule.appointmentName,
    status: "booked",
    startTime: { $lt: windowEnd },
    endTime: { $gt: windowStart },
  })
    .select("startTime endTime")
    .sort({ startTime: 1 })
    .lean();

  const booked = appointments
    .map((appt) => ({
      start: Math.max(
        new Date(appt.startTime).getTime(),
        windowStart.getTime(),
      ),
      end: Math.min(new Date(appt.endTime).getTime(), windowEnd.getTime()),
    }))
    .filter((interval) => interval.end > interval.start);

  // Merge overlapping or adjacent booked intervals
  const merged = [];
  for (const interval of booked) {
    const last = merged[merged.length - 1];
    if (last && interval.start <= last.end) {
      last.end = Math.max(last.end, interval.end);
    } else {
      merged.push({ ...interval });
    }
  }

  // Find remaining free gaps >= schedule.durationMinutes
  const freeSlots = [];
  let cursor = windowStart.getTime();

  for (const interval of merged) {
    if (interval.start - cursor >= minMs) {
      freeSlots.push({
        start: new Date(cursor),
        end: new Date(interval.start),
      });
    }
    cursor = Math.max(cursor, interval.end);
  }

  if (windowEnd.getTime() - cursor >= minMs) {
    freeSlots.push({
      start: new Date(cursor),
      end: new Date(windowEnd.getTime()),
    });
  }

  return {
    scheduleId: schedule._id,
    appointmentName: schedule.appointmentName,
    durationMinutes: slotMinutes,
    isFullyBooked: freeSlots.length === 0,
    bookedCount: appointments.length,
    freeSlots,
  };
};
