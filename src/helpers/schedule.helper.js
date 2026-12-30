import Appointment from "../models/Appointment.js";
import Schedule from "../models/Schedule.js";
import { google } from "googleapis";

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function buildEmptyWorkingHours() {
  return {
    mon: { enabled: false, ranges: [] },
    tue: { enabled: false, ranges: [] },
    wed: { enabled: false, ranges: [] },
    thu: { enabled: false, ranges: [] },
    fri: { enabled: false, ranges: [] },
    sat: { enabled: false, ranges: [] },
    sun: { enabled: false, ranges: [] },
  };
}

function formatInTimeZone(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const weekdayShort = (map.weekday || "").toLowerCase().slice(0, 3);
  const dayKey = DAY_KEYS.includes(weekdayShort) ? weekdayShort : "mon";
  const hour = map.hour === "24" ? "00" : map.hour;
  const hhmm = `${hour}:${map.minute}`;

  return { dayKey, hhmm };
}

function mergeRanges(ranges) {
  const sorted = [...ranges].sort((a, b) => a.start.localeCompare(b.start));
  const merged = [];

  for (const r of sorted) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end) {
      if (r.end > last.end) last.end = r.end;
    } else {
      merged.push({ start: r.start, end: r.end });
    }
  }

  return merged;
}

/**
 * Fetches Google Calendar timezone and derives/updates weekly workingHours
 * from Google events (preserving any existing schedule hours if present).
 */
export async function getGoogleCalendarAvailability(
  oauth2Client,
  calendarId = "primary",
  existingSchedule = null,
) {
  const calendar = google.calendar({ version: "v3", auth: oauth2Client });

  const metaRes = await calendar.calendars.get({ calendarId });
  const timezone = metaRes.data?.timeZone || existingSchedule?.timezone || null;

  const hasExistingHours =
    existingSchedule?.workingHours &&
    Object.values(existingSchedule.workingHours).some(
      (d) => d?.enabled && Array.isArray(d.ranges) && d.ranges.length > 0,
    );

  if (hasExistingHours) {
    return {
      timezone,
      workingHours: existingSchedule.workingHours,
    };
  }

  const now = new Date();
  const timeMin = new Date(
    now.getTime() - 30 * 24 * 60 * 60 * 1000,
  ).toISOString();
  const timeMax = new Date(
    now.getTime() + 30 * 24 * 60 * 60 * 1000,
  ).toISOString();

  const eventsRes = await calendar.events.list({
    calendarId,
    timeMin,
    timeMax,
    singleEvents: true,
    orderBy: "startTime",
    maxResults: 250,
  });

  const workingHours = buildEmptyWorkingHours();
  const tzForFormatting = timezone || "UTC";

  for (const ev of eventsRes.data?.items || []) {
    if (ev.status === "cancelled") continue;
    const startRaw = ev.start?.dateTime;
    const endRaw = ev.end?.dateTime;
    if (!startRaw || !endRaw) continue; // skip all-day events

    const startDate = new Date(startRaw);
    const endDate = new Date(endRaw);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      continue;
    }

    const startFmt = formatInTimeZone(startDate, tzForFormatting);
    const endFmt = formatInTimeZone(endDate, tzForFormatting);

    workingHours[startFmt.dayKey].ranges.push({
      start: startFmt.hhmm,
      end: endFmt.hhmm,
    });
    workingHours[startFmt.dayKey].enabled = true;
  }

  for (const key of DAY_KEYS) {
    workingHours[key].ranges = mergeRanges(workingHours[key].ranges);
    workingHours[key].enabled = workingHours[key].ranges.length > 0;
  }

  return { timezone, workingHours };
}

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
