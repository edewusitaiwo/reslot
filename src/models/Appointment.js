import mongoose from "mongoose";

const appointmentSchema = new mongoose.Schema(
  {
    business: {
      type: mongoose.Schema.ObjectId,
      ref: "Business",
      required: [true, "An appointment must belong to a business tenant"],
    },
    client: {
      type: mongoose.Schema.ObjectId,
      ref: "Client",
      required: [true, "An appointment must reference a client"],
    },
    serviceName: {
      type: String,
      required: [true, "Please specify the name of the booked service"],
      trim: true,
    },
    startTime: {
      type: Date,
      required: [true, "Please specify the appointment start time"],
    },
    endTime: {
      type: Date,
      required: [true, "Please specify the appointment end time"],
      validate: {
        validator: function (value) {
          return value > this.startTime;
        },
        message: "End time must be strictly later than start time",
      },
    },
    status: {
      type: String,
      enum: {
        values: ["booked", "cancelled", "completed", "no-show"],
        message: "{VALUE} is not a valid appointment status",
      },
      default: "booked",
    },
    source: {
      type: String,
      enum: {
        values: ["manual", "google_calendar", "outlook", "calendly", "custom"],
        message: "{VALUE} is not a valid appointment source",
      },
      default: "manual",
    },
    externalEventId: {
      type: String,
      trim: true,
    },
    googleEventId: {
      type: String,
      default: null,
    },
    notes: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  },
);

appointmentSchema.pre("validate", async function (next) {
  if (this.business && this.client) {
    const Client = mongoose.models.Client || mongoose.model("Client");
    const clientDoc = await Client.findOne({
      _id: this.client,
      business: this.business,
    });
    if (!clientDoc) {
      return next(
        new Error(
          "Validation error: The specified client does not belong to this business tenant",
        ),
      );
    }
  }
});

appointmentSchema.index({ business: 1, startTime: 1, status: 1 });

const Appointment = mongoose.model("Appointment", appointmentSchema);

export default Appointment;
