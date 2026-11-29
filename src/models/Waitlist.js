import mongoose from "mongoose";

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

const waitlistSchema = new mongoose.Schema(
  {
    business: {
      type: mongoose.Schema.ObjectId,
      ref: "Business",
      required: [true, "A waitlist entry must belong to a business tenant"],
    },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, trim: true, default: "" },
    status: {
      type: String,
      enum: {
        values: ["active", "paused", "fulfilled", "cancelled"],
        message: "{VALUE} is not a valid waitlist status",
      },
      default: "active",
    },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + TWENTY_FOUR_HOURS_MS),
    },
  },
  {
    timestamps: true,
  },
);

waitlistSchema.index({ business: 1, status: 1, serviceName: 1 });
waitlistSchema.index({ status: 1, expiresAt: 1 });

const Waitlist = mongoose.model("Waitlist", waitlistSchema);

export default Waitlist;
