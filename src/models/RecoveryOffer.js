import mongoose from "mongoose";

const recoveryOfferSchema = new mongoose.Schema(
  {
    business: {
      type: mongoose.Schema.ObjectId,
      ref: "Business",
      required: [true, "A recovery offer must belong to a business tenant"],
    },
    recovery: {
      type: mongoose.Schema.ObjectId,
      ref: "Recovery",
      required: [true, "A recovery offer must reference a recovery process"],
    },
    waitlistEntry: {
      type: mongoose.Schema.ObjectId,
      ref: "Waitlist",
      required: [true, "A recovery offer must reference a waitlist entry"],
    },
    provider: {
      type: String,
      enum: ["google", "calendly"],
      default: "google",
    },
    status: {
      type: String,
      enum: {
        values: ["pending", "accepted", "rejected", "expired", "cancelled"],
        message: "{VALUE} is not a valid recovery offer status",
      },
      default: "pending",
    },
    sentAt: {
      type: Date,
    },
    claimedAt: {
      type: Date,
    },
    expiresAt: {
      type: Date,
      required: [true, "A recovery offer must have an expiration time"],
    },
  },
  {
    timestamps: true,
  },
);

// Indexes for quick lookups and expiration jobs
recoveryOfferSchema.index({ business: 1, recovery: 1, waitlistEntry: 1 });
recoveryOfferSchema.index({ status: 1, expiresAt: 1 });

const RecoveryOffer = mongoose.model("RecoveryOffer", recoveryOfferSchema);

export default RecoveryOffer;
