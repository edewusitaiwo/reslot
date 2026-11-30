import mongoose from "mongoose";

const appointmentSchema = new mongoose.Schema(
  {
    business: {
      type: mongoose.Schema.ObjectId,
      ref: "Business",
      required: true,
    },
    client: {
      type: mongoose.Schema.ObjectId,
      ref: "Client",
      required: false,
    },
    clientName: { type: String }, // Not required
    clientEmail: { type: String, lowercase: true, trim: true }, // Not required
    appointmentName: { type: String, required: true },
    bookingUrl: {
      type: String,
      trim: true,
      default: "",
    },
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true },
    status: {
      type: String,
      enum: ["booked", "cancelled", "completed"],
      default: "booked",
    },
    source: {
      type: String,
      enum: ["google_calendar", "calendly", "manual"],
      default: "google_calendar",
    },
    externalEventId: { type: String, index: true },
    googleEventId: { type: String, index: true },
    cancelUrl: { type: String },
    notes: { type: String },
  },
  { timestamps: true },
);

appointmentSchema.pre("validate", async function () {
  if (this.business && this.client) {
    const Client = mongoose.models.Client || mongoose.model("Client");
    const clientDoc = await Client.findOne({
      _id: this.client,
      business: this.business,
    });
    if (!clientDoc) {
      return new Error(
        "Validation error: The specified client does not belong to this business tenant",
      );
    }
  }
});

appointmentSchema.index({ business: 1, startTime: 1, status: 1 });

const Appointment = mongoose.model("Appointment", appointmentSchema);

export default Appointment;
