import "dotenv/config";
import mongoose from "mongoose";
import Schedule from "../models/Schedule.js";
import { checkGoogleScheduleAvailability } from "../services/googleCalendar.service.js";

const scheduleId = process.argv[2];
const hoursAhead = Number(process.argv[3] || 720);

if (!scheduleId) {
  console.error(
    "Usage: node src/scripts/test-google-availability.js <scheduleId> [hoursAhead]",
  );
  process.exit(1);
}

try {
  await mongoose.connect(process.env.DATABASE_URL);

  const schedule = await Schedule.findById(scheduleId).lean();
  if (!schedule) {
    throw new Error(`Schedule not found: ${scheduleId}`);
  }

  const windowStart = new Date();
  const windowEnd = new Date(
    windowStart.getTime() + hoursAhead * 60 * 60 * 1000,
  );

  const result = await checkGoogleScheduleAvailability({
    businessId: schedule.business,
    schedule,
    windowStart,
    windowEnd,
    timeZone: "Africa/Lagos",
  });

  console.log(JSON.stringify(result, null, 2));
} catch (err) {
  console.error("Availability test failed:", err.response?.data || err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
