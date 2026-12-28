import axios from "axios";
import Recovery from "../models/Recovery.js";
import Business from "../models/Business.js";

const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";

export const sendEmail = async ({
  to,
  toName,
  subject,
  htmlContent,
  textContent,
}) => {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.BREVO_SENDER_EMAIL;
  const senderName = process.env.BREVO_SENDER_NAME || "ReSlot";

  if (!apiKey || !senderEmail) {
    throw new Error(
      "Missing BREVO_API_KEY or BREVO_SENDER_EMAIL environment variables",
    );
  }

  const payload = {
    sender: { name: senderName, email: senderEmail },
    to: [{ email: to, name: toName || to }],
    subject,
    ...(htmlContent && { htmlContent }),
    ...(textContent && { textContent }),
  };

  const { data } = await axios.post(BREVO_API_URL, payload, {
    headers: {
      "api-key": apiKey,
      "content-type": "application/json",
      accept: "application/json",
    },
  });

  return data;
};

export const sendRecoveryOfferEmail = async (recoveryId, options = {}) => {
  const { candidateIndex = null } = options;

  const recovery = await Recovery.findById(recoveryId);
  if (!recovery) {
    throw new Error(`Recovery not found: ${recoveryId}`);
  }

  const candidates = recovery.eligibleCandidates || [];
  if (!candidates.length) {
    return { skipped: true, reason: "No eligibleCandidates in MongoDB" };
  }

  const offeredIds = new Set(
    (recovery.offeredWaitlistEntries || []).map((id) => id.toString()),
  );

  let candidate = null;
  if (candidateIndex !== null) {
    candidate = candidates[candidateIndex] || null;
    if (!candidate?.email) {
      return {
        skipped: true,
        reason: `No eligible candidate with email at index ${candidateIndex}`,
      };
    }
  } else {
    candidate =
      candidates.find(
        (c) => c?.email && !offeredIds.has(c.waitlistEntry?.toString()),
      ) || null;
  }

  if (!candidate?.email) {
    return {
      skipped: true,
      reason: "All eligibleCandidates have already been emailed",
    };
  }

  const business = await Business.findById(recovery.business).select("name");
  const businessName = business?.name || "ReSlot";

  const details = recovery.cancelledAppointmentDetails || {};
  const appointmentName = details.appointmentName || "Appointment";
  const startLabel = details.startTime
    ? new Date(details.startTime).toLocaleString()
    : "soon";
  const claimUrl =
    details.bookingUrl ||
    process.env.FRONTEND_URL ||
    "https://reslot-2o7h.onrender.com";

  const result = await sendEmail({
    to: candidate.email,
    toName: candidate.name,
    subject: `Slot opened: ${appointmentName} at ${businessName}`,
    textContent: `Hi ${candidate.name}, a ${appointmentName} slot at ${businessName} on ${startLabel} just opened up. Book here: ${claimUrl}`,
    htmlContent: `
      <p>Hi ${candidate.name},</p>
      <p>A <strong>${appointmentName}</strong> slot at <strong>${businessName}</strong> on <strong>${startLabel}</strong> just opened up.</p>
      <p><a href="${claimUrl}">Claim this slot</a></p>
    `,
  });

  const candidateId = candidate.waitlistEntry?.toString();

  recovery.selectedCandidate = {
    waitlistEntry: candidate.waitlistEntry,
    name: candidate.name,
    email: candidate.email,
    phone: candidate.phone || "",
  };

  if (candidateId) {
    recovery.offeredWaitlistEntries = Array.from(
      new Set([
        ...(recovery.offeredWaitlistEntries || []).map((id) => id.toString()),
        candidateId,
      ]),
    );
  }

  recovery.offerSentToEmail = candidate.email;
  recovery.offerSentAt = new Date();
  await recovery.save();

  return {
    sent: true,
    messageId: result?.messageId,
    to: candidate.email,
    waitlistEntry: candidate.waitlistEntry,
  };
};
