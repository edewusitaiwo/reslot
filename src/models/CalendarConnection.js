import mongoose from "mongoose";
import { encryptToken, decryptToken } from "../utils/encryption.js";

const calendarConnectionSchema = new mongoose.Schema(
  {
    business: {
      type: mongoose.Schema.ObjectId,
      ref: "Business",
      required: [
        true,
        "A calendar connection must belong to a business tenant",
      ],
    },
    provider: {
      type: String,
      enum: {
        values: ["google", "outlook", "calendly", "custom"],
        message: "{VALUE} is not a supported calendar provider",
      },
      default: "google",
      required: true,
    },
    accountEmail: {
      type: String,
      required: [true, "Connected account email is required"],
      trim: true,
      lowercase: true,
    },
    selectedCalendarId: {
      type: String,
      default: "primary",
      trim: true,
    },
    accessToken: {
      type: String,
      required: [true, "Access token is required"],
      select: false,
    },
    refreshToken: {
      type: String,
      required: [true, "Refresh token is required"],
      select: false,
    },
    tokenExpiresAt: {
      type: Date,
      required: function () {
        return this.provider !== "custom";
      },
    },
    status: {
      type: String,
      enum: ["active", "disconnected", "error", "expired"],
      default: "active",
    },
    lastSyncedAt: {
      type: Date,
    },
    webhookChannelId: {
      type: String,
      index: true,
    },
    webhookResourceId: {
      type: String,
    },
    webhookExpiration: {
      type: Date,
    },
    syncMetadata: {
      organizationUri: { type: String, default: null },
      webhookSubscriptionId: { type: String, default: null },
      webhookSecret: { type: String, default: null },
      syncToken: { type: String },
      channelId: { type: String },
      resourceId: { type: String },
      channelExpiresAt: { type: Date },
      userUri: { type: String, default: null },
      webhookSigningKey: { type: String, default: null, select: false },
    },
  },
  {
    timestamps: true,
  },
);

calendarConnectionSchema.pre("save", function () {
  if (
    this.isModified("accessToken") &&
    this.accessToken &&
    !this.accessToken.includes(":")
  ) {
    this.accessToken = encryptToken(this.accessToken);
  }
  if (
    this.isModified("refreshToken") &&
    this.refreshToken &&
    !this.refreshToken.includes(":")
  ) {
    this.refreshToken = encryptToken(this.refreshToken);
  }
});

calendarConnectionSchema.methods.getDecryptedAccessToken = function () {
  return decryptToken(this.accessToken);
};

calendarConnectionSchema.methods.getDecryptedRefreshToken = function () {
  return decryptToken(this.refreshToken);
};

calendarConnectionSchema.index({ business: 1, provider: 1 }, { unique: true });

const CalendarConnection = mongoose.model(
  "CalendarConnection",
  calendarConnectionSchema,
);

export default CalendarConnection;
