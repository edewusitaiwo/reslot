import Recovery from "../models/Recovery.js";
import Appointment from "../models/Appointment.js";
import Waitlist from "../models/Waitlist.js";
import { expireStaleWaitlistEntries } from "../helpers/waitlist.helper.js";
import { expirePastDueRecoveries } from "../jobs/recoveryExpiration.job.js";

export const findEligibleWaitlistCandidates = async (
  appointment,
  businessId,
) => {
  const now = new Date();

  const waitlistEntries = await Waitlist.find({
    business: businessId,
    status: "active",
    $or: [
      { expiresAt: { $exists: false } },
      { expiresAt: null },
      { expiresAt: { $gt: now } },
    ],
    updatedAt: { $gte: appointment.createdAt },
  })
    .sort({ updatedAt: 1 })
    .limit(5);

  return waitlistEntries.map((entry) => ({
    waitlistEntry: entry._id,
    name: entry.name,
    email: entry.email,
    phone: entry.phone || "",
  }));
};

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

  // Expire any past-due recoveries for this business first
  await expirePastDueRecoveries(businessId);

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

  const now = new Date();

  // If the appointment startTime has already passed, mark recovery as expired immediately
  if (new Date(appointment.startTime) <= now) {
    const expiredRecovery = await Recovery.create({
      business: businessId,
      originalAppointment: appointment._id,
      cancelledAppointmentDetails: {
        appointmentName: appointment.appointmentName,
        startTime: appointment.startTime,
        endTime: appointment.endTime,
        clientName:
          appointment.clientName ||
          appointment.client?.name ||
          "Unknown Client",
        bookingUrl: appointment.bookingUrl,
      },
      eligibleCandidates: [],
      status: "expired",
      recoveryResult:
        "Appointment start time had already passed upon cancellation",
    });

    console.log(
      `[Recovery Engine] Recovery (${expiredRecovery._id}) created as expired — startTime (${appointment.startTime}) already passed.`,
    );

    return expiredRecovery;
  }

  // Flip any active waitlist entries older than 24 hours to "cancelled" before matching
  await expireStaleWaitlistEntries(businessId);

  // Get up to 5 earliest active waitlist entries who joined between booking & cancellation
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
      clientName:
        appointment.clientName || appointment.client?.name || "Unknown Client",
      bookingUrl: appointment.bookingUrl,
    },
    eligibleCandidates,
    selectedCandidate: topCandidate
      ? {
          waitlistEntry: topCandidate.waitlistEntry,
          name: topCandidate.name,
          email: topCandidate.email,
          phone: topCandidate.phone || "",
        }
      : undefined,
    status: topCandidate ? "processing" : "failed",
    recoveryResult: topCandidate
      ? undefined
      : "No waitlist entries joined during the appointment window",
  });

  console.log(
    `[Recovery Engine] Recovery (${recovery._id}) created. Shortlisted: ${eligibleCandidates.length}/5, First Candidate: ${topCandidate ? `${topCandidate.name} (${topCandidate.email})` : "None"}`,
  );

  return recovery;
};

export const selectNextCandidate = (recovery, alreadyOfferedClientIds = []) => {
  const offeredSet = new Set(
    alreadyOfferedClientIds.map((id) => id.toString()),
  );

  const nextCandidate = recovery.eligibleCandidates.find(
    (candidate) => !offeredSet.has(candidate.client.toString()),
  );

  return nextCandidate || null;
};
