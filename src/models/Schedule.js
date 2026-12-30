import mongoose from "mongoose";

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
      default: null,
      trim: true,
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
