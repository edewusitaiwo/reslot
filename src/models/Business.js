import mongoose from "mongoose";

const businessSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Please provide a business name"],
      trim: true,
    },
    businessType: {
      type: String,
      required: [true, "Please specify a business type"],
    },
    owner: {
      type: mongoose.Schema.ObjectId,
      ref: "User",
      required: [true, "A business must belong to a registered user owner"],
    },
    email: {
      type: String,
      required: [true, "Please provide a business email address"],
      lowercase: true,
      trim: true,
    },
    phone: {
      type: String,
      required: [true, "Please provide a business phone number"],
      trim: true,
    },
    address: {
      type: String,
      required: [true, "Please provide a business address"],
      trim: true,
    },
    timezone: {
      type: String,
      default: "Africa/Lagos",
      trim: true,
    },
    status: {
      type: String,
      enum: ["active", "suspended", "trialing"],
      default: "active",
    },
  },
  {
    timestamps: true,
  },
);

const Business = mongoose.model("Business", businessSchema);

export default Business;
