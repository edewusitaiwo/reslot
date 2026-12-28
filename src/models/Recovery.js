import mongoose from "mongoose";

const recoveryCandidateSchema = new mongoose.Schema(
  {
    waitlistEntry: {
      type: mongoose.Schema.ObjectId,
      ref: "Waitlist",
      required: true,
    },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, trim: true, default: "" },
    score: { type: Number, default: 0 },
  },
  { _id: false },
);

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
      bookingUrl: {
        type: String,
        trim: true,
        default: "",
      },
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
    eligibleCandidates: [recoveryCandidateSchema],
    offeredWaitlistEntries: [
      {
        type: mongoose.Schema.ObjectId,
        ref: "Waitlist",
      },
    ],
    offerSentToEmail: {
      type: String,
      lowercase: true,
      trim: true,
      default: "",
    },
    offerSentAt: {
      type: Date,
    },
    selectedCandidate: {
      waitlistEntry: {
        type: mongoose.Schema.ObjectId,
        ref: "Waitlist",
      },
      name: { type: String, trim: true },
      email: { type: String, lowercase: true, trim: true },
      phone: { type: String, trim: true, default: "" },
    },
    acceptedCandidate: {
      waitlistEntry: {
        type: mongoose.Schema.ObjectId,
        ref: "Waitlist",
      },
      client: {
        type: mongoose.Schema.ObjectId,
        ref: "Client",
      },
      name: { type: String, trim: true },
      email: { type: String, lowercase: true, trim: true },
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
