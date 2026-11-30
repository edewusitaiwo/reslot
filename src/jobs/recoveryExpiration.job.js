import Recovery from "../models/Recovery.js";
import RecoveryOffer from "../models/RecoveryOffer.js";

export const expirePastDueRecoveries = async (businessId = null) => {
  const now = new Date();

  const filter = {
    status: { $in: ["pending", "processing", "awaiting_response"] },
    "cancelledAppointmentDetails.startTime": { $lte: now },
    ...(businessId && { business: businessId }),
  };

  const pastDueRecoveries = await Recovery.find(filter).select("_id");

  if (pastDueRecoveries.length === 0) {
    return 0;
  }

  const recoveryIds = pastDueRecoveries.map((r) => r._id);

  await Recovery.updateMany(
    { _id: { $in: recoveryIds } },
    {
      $set: {
        status: "expired",
        recoveryResult:
          "Expired automatically after appointment start time passed",
      },
    },
  );

  await RecoveryOffer.updateMany(
    { recovery: { $in: recoveryIds }, status: "pending" },
    { $set: { status: "expired" } },
  );

  console.log(
    `[Recovery Expiration] Expired ${recoveryIds.length} past-due recoveries`,
  );

  return recoveryIds.length;
};

export const startRecoveryExpirationJob = (intervalMs = 5 * 60 * 1000) => {
  // Run immediately on server start, then every 5 minutes
  expirePastDueRecoveries().catch((err) =>
    console.error("[Recovery Expiration Job Error]:", err),
  );

  return setInterval(() => {
    expirePastDueRecoveries().catch((err) =>
      console.error("[Recovery Expiration Job Error]:", err),
    );
  }, intervalMs);
};
