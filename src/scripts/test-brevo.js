import "dotenv/config";
import mongoose from "mongoose";
import { sendRecoveryOfferEmail } from "../services/brevo.service.js";

const recoveryId = process.argv[2];

if (!recoveryId) {
  console.error("Usage: node scripts/test-brevo.js <recoveryId>");
  process.exit(1);
}

try {
  await mongoose.connect(process.env.DATABASE_URL);
  const result = await sendRecoveryOfferEmail(recoveryId);
  console.log("Result:", result);
} catch (err) {
  console.error("Test failed:", err.response?.data || err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
