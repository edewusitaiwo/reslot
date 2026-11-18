import mongoose from "mongoose";

const recoverySchema = new mongoose.Schema(
  {
    business: {
      type: mongoose.Schema.ObjectId,
      ref: "Business",
      required: [true, "A recovery process must belong to a business tenant"],
    },
    originalAppointment: {
      type: mongoose.Schema.ObjectId,
      ref: "Appointment",
      required: [
        true,
        "A recovery process must reference an original cancelled appointment",
      ],
    },
    cancelledAppointmentDetails: {
      appointmentName: { type: String, required: true },
      startTime: { type: Date, required: true },
      endTime: { type: Date, required: true },
      clientName: { type: String },
    },
    status: {
      type: String,
      enum: {
        values: [
          "pending",
          "processing",
          "awaiting_response",
          "recovered",
          "expired",
          "failed",
          "cancelled",
        ],
        message: "{VALUE} is not a valid recovery status",
      },
      default: "pending",
    },
    eligibleCandidates: [
      {
        client: {
          type: mongoose.Schema.ObjectId,
          ref: "Client",
        },
        waitlistEntry: {
          type: mongoose.Schema.ObjectId,
          ref: "Waitlist",
        },
        score: { type: Number, default: 0 },
      },
    ],
    selectedCandidate: {
      client: {
        type: mongoose.Schema.ObjectId,
        ref: "Client",
      },
      waitlistEntry: {
        type: mongoose.Schema.ObjectId,
        ref: "Waitlist",
      },
    },
    acceptedCandidate: {
      type: mongoose.Schema.ObjectId,
      ref: "Client",
    },
    recoveryResult: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  },
);

// Indexes for fast multi-tenant querying and deduplication check
recoverySchema.index({ business: 1, originalAppointment: 1 }, { unique: true });
recoverySchema.index({ business: 1, status: 1 });

const Recovery = mongoose.model("Recovery", recoverySchema);

export default Recovery;
