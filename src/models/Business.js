import mongoose from "mongoose";

const businessSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Business name is required"],
      trim: true,
      maxlength: [100, "Business name cannot exceed 100 characters"],
    },
    slug: {
      type: String,
      required: [true, "Business slug is required"],
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    contactEmail: {
      type: String,
      required: [true, "Contact email is required"],
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, "Please provide a valid email address"],
    },
    phone: {
      type: String,
      trim: true,
    },
    industry: {
      type: String,
      required: [true, "Business industry or type is required"],
      trim: true,
    },
    status: {
      type: String,
      enum: ["active", "suspended", "trial", "inactive"],
      default: "trial",
    },
    defaultNotificationChannel: {
      type: String,
      enum: ["sms", "whatsapp", "webhook", "dual"],
      default: "sms",
    },
    settings: {
      autoRecoveryEnabled: {
        type: Boolean,
        default: true,
      },
    },
    notificationDelayMinutes: {
      type: Number,
      default: 15,
    },
  },
  {
    timestamps: true,
  },
);

const Business = mongoose.model("Business", businessSchema);

export default Business;
