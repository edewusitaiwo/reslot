import mongoose from "mongoose";

const clientSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Please provide the client name"],
      trim: true,
    },
    email: {
      type: String,
      lowercase: true,
      trim: true,
    },
    phone: {
      type: String,
      trim: true,
    },
    preferredChannel: {
      type: String,
      enum: ["email", "sms", "whatsapp"],
      default: "email",
    },
    business: {
      type: mongoose.Schema.ObjectId,
      ref: "Business",
      required: [true, "A client must belong to a specific business tenant"],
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

clientSchema.index({ business: 1, email: 1 }, { unique: true, sparse: true });

const Client = mongoose.model("Client", clientSchema);

export default Client;
