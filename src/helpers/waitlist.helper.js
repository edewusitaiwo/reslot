import Waitlist from "../models/Waitlist.js";

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export const expireStaleWaitlistEntries = async (businessId = null) => {
  const now = new Date();
  const fallbackCutoff = new Date(now.getTime() - TWENTY_FOUR_HOURS_MS);

  const filter = {
    status: "active",
    ...(businessId && { business: businessId }),
    $or: [
      { expiresAt: { $lte: now } },
      // Handles older records created before expiresAt was added
      { expiresAt: { $exists: false }, updatedAt: { $lte: fallbackCutoff } },
    ],
  };

  const result = await Waitlist.updateMany(filter, {
    $set: { status: "cancelled" },
  });

  if (result.modifiedCount > 0) {
    console.log(
      `[Waitlist Expiration] Cancelled ${result.modifiedCount} expired active waitlist entries`,
    );
  }

  return result.modifiedCount;
};

export const startWaitlistExpirationJob = (intervalMs = 15 * 60 * 1000) => {
  // Run once on startup, then every 15 minutes
  expireStaleWaitlistEntries().catch((err) =>
    console.error("[Waitlist Expiration Job Error]:", err),
  );

  return setInterval(() => {
    expireStaleWaitlistEntries().catch((err) =>
      console.error("[Waitlist Expiration Job Error]:", err),
    );
  }, intervalMs);
};
