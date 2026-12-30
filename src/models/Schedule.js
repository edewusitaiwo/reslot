import mongoose from "mongoose";

const timeRangeSchema = new mongoose.Schema(
  {
    start: {
      type: String, // "HH:mm" (24-hour format)
      required: true,
      match: [/^([01]\d|2[0-3]):([0-5]\d)$/, "Start time must be HH:mm"],
    },
    end: {
      type: String, // "HH:mm" (24-hour format)
      required: true,
      match: [/^([01]\d|2[0-3]):([0-5]\d)$/, "End time must be HH:mm"],
    },
  },
  { _id: false },
);

const dayHoursSchema = new mongoose.Schema(
  {
    enabled: { type: Boolean, default: false },
    ranges: {
      type: [timeRangeSchema],
      default: [], // Supports split shifts (e.g. 09:00-12:00 & 14:00-18:00)
    },
  },
  { _id: false },
);

const scheduleSchema = new mongoose.Schema(
  {
    business: {
      type: mongoose.Schema.ObjectId,
      ref: "Business",
      required: [true, "A schedule must belong to a business tenant"],
    },
    provider: {
      type: String,
      enum: ["google", "calendly", "custom"],
      default: "google",
    },
    calendarId: {
      type: String,
      default: "primary",
      trim: true,
    },
    appointmentName: {
      type: String,
      required: [true, "Schedule name is required"],
      trim: true,
    },
    durationMinutes: {
      type: Number,
      default: 30,
    },
    timezone: {
      type: String,
      default: null, // Populate from Google calendar.calendars.get() / Calendly / user input
      trim: true,
    },
    workingHours: {
      mon: { type: dayHoursSchema, default: () => ({}) },
      tue: { type: dayHoursSchema, default: () => ({}) },
      wed: { type: dayHoursSchema, default: () => ({}) },
      thu: { type: dayHoursSchema, default: () => ({}) },
      fri: { type: dayHoursSchema, default: () => ({}) },
      sat: { type: dayHoursSchema, default: () => ({}) },
      sun: { type: dayHoursSchema, default: () => ({}) },
    },
    location: {
      type: String,
      trim: true,
      default: "",
    },
    bookingUrl: {
      type: String,
      trim: true,
      default: "",
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  },
);

// Prevent duplicate schedules with the same name per business & provider
scheduleSchema.index(
  { business: 1, provider: 1, appointmentName: 1 },
  { unique: true },
);

const Schedule = mongoose.model("Schedule", scheduleSchema);

export default Schedule;
