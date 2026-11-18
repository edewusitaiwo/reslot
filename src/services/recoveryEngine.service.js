import Recovery from "../models/Recovery.js";
import Appointment from "../models/Appointment.js";
import Waitlist from "../models/Waitlist.js";

/**
 * Finds the first 5 active waitlist entries for this business created
 * AFTER the appointment was booked and BEFORE it was cancelled.
 */
export const findEligibleWaitlistCandidates = async (
  appointment,
  businessId,
) => {
  const now = new Date();

  const waitlistEntries = await Waitlist.find({
    business: businessId,
    status: "active",
    createdAt: {
      $gte: appointment.createdAt,
      $lte: now,
    },
    $or: [
      { expiresAt: { $exists: false } },
      { expiresAt: null },
      { expiresAt: { $gt: now } },
    ],
  })
    .sort({ createdAt: 1 }) // First-come, first-served (oldest first)
    .limit(5)
    .populate("client", "name email phone");

  const candidates = [];

  for (const entry of waitlistEntries) {
    if (!entry.client) continue;

    // Exclude the client who just cancelled this appointment
    if (
      appointment.client &&
      entry.client._id.toString() === appointment.client._id.toString()
    ) {
      continue;
    }

    candidates.push({
      client: entry.client._id,
      waitlistEntry: entry._id,
      score: 0,
    });
  }

  return candidates;
};

/**
 * Selects the next client from the 5 shortlisted candidates who hasn't received an offer yet.
 */
export const selectNextCandidate = (recovery, alreadyOfferedClientIds = []) => {
  const offeredSet = new Set(
    alreadyOfferedClientIds.map((id) => id.toString()),
  );

  const nextCandidate = recovery.eligibleCandidates.find(
    (candidate) => !offeredSet.has(candidate.client.toString()),
  );

  return nextCandidate || null;
};

/**
 * Standardized entry point whenever an appointment is cancelled
 * (from ReSlot, Google Calendar, or Calendly).
 */
export const handleAppointmentCancellation = async (
  appointmentId,
  businessId,
) => {
  const appointment = await Appointment.findOne({
    _id: appointmentId,
    business: businessId,
  }).populate("client", "name");

  if (!appointment || appointment.status !== "cancelled") {
    return null;
  }

  // Prevent duplicate recovery processes
  const existingRecovery = await Recovery.findOne({
    business: businessId,
    originalAppointment: appointment._id,
  });

  if (existingRecovery) {
    console.log(
      `[Recovery Engine] Duplicate alert ignored. Recovery already exists for appointment ${appointment._id}`,
    );
    return existingRecovery;
  }

  // Get up to 5 earliest waitlist clients who joined between booking & cancellation
  const eligibleCandidates = await findEligibleWaitlistCandidates(
    appointment,
    businessId,
  );

  const topCandidate =
    eligibleCandidates.length > 0 ? eligibleCandidates[0] : null;

  const recovery = await Recovery.create({
    business: businessId,
    originalAppointment: appointment._id,
    cancelledAppointmentDetails: {
      appointmentName: appointment.appointmentName,
      startTime: appointment.startTime,
      endTime: appointment.endTime,
      clientName: appointment.client?.name || "Unknown Client",
    },
    eligibleCandidates,
    selectedCandidate: topCandidate
      ? {
          client: topCandidate.client,
          waitlistEntry: topCandidate.waitlistEntry,
        }
      : undefined,
    status: topCandidate ? "processing" : "failed",
    recoveryResult: topCandidate
      ? undefined
      : "No waitlist clients joined during the appointment window",
  });

  console.log(
    `[Recovery Engine] Recovery (${recovery._id}) created. Shortlisted: ${eligibleCandidates.length}/5, First Candidate: ${topCandidate ? topCandidate.client : "None"}`,
  );

  return recovery;
};
