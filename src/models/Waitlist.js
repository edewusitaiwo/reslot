import mongoose from "mongoose";

const waitlistSchema = new mongoose.Schema(
  {
    business: {
      type: mongoose.Schema.ObjectId,
      ref: "Business",
      required: [true, "A waitlist entry must belong to a business tenant"],
    },
    client: {
      type: mongoose.Schema.ObjectId,
      ref: "Client",
      required: [true, "A waitlist entry must reference a client"],
    },
    serviceName: {
      type: String,
      required: [true, "Please specify the requested service name"],
      trim: true,
    },
    preferredDays: {
      type: [String],
      enum: {
        values: [
          "monday",
          "tuesday",
          "wednesday",
          "thursday",
          "friday",
          "saturday",
          "sunday",
          "any",
        ],
        message: "{VALUE} is not a valid day option",
      },
      default: ["any"],
    },
    preferredTime: {
      type: String,
      trim: true,
      default: "any",
    },
    availability: {
      type: String,
      trim: true,
    },
    status: {
      type: String,
      enum: {
        values: ["active", "paused", "fulfilled", "cancelled"],
        message: "{VALUE} is not a valid waitlist status",
      },
      default: "active",
    },
    notes: {
      type: String,
      trim: true,
    },
    expiresAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  },
);

waitlistSchema.index({ business: 1, status: 1, serviceName: 1 });

const Waitlist = mongoose.model("Waitlist", waitlistSchema);

export default Waitlist;
