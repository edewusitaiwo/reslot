import { google } from "googleapis";
import { createGoogleOAuthClient } from "../config/googleAuth.js";
import Business from "../models/Business.js";
import CalendarConnection from "../models/CalendarConnection.js";
import { decryptToken } from "../utils/encryption.js";
import Appointment from "../models/Appointment.js";
import { handleAppointmentCancellation } from "../services/recoveryEngine.service.js";

export const syncGoogleCalendarEventsForBusiness = async (businessId) => {
  const business = await Business.findById(businessId);
  if (!business) return;

  const connection = await CalendarConnection.findOne({
    business: business._id,
    provider: "google",
  }).select("+accessToken +refreshToken");

  if (!connection || connection.status !== "active") return;

  const oauth2Client = createGoogleOAuthClient();
  const decryptedAccessToken = decryptToken(connection.accessToken);
  const decryptedRefreshToken = decryptToken(connection.refreshToken);

  oauth2Client.setCredentials({
    access_token: decryptedAccessToken,
    refresh_token:
      decryptedRefreshToken !== "N/A" ? decryptedRefreshToken : undefined,
  });

  const calendarApi = google.calendar({ version: "v3", auth: oauth2Client });

  const defaultTimeMin = new Date();
  defaultTimeMin.setDate(defaultTimeMin.getDate() - 30);

  let rawItems = [];
  let pageToken = undefined;

  do {
    const response = await calendarApi.events.list({
      calendarId: connection.selectedCalendarId || "primary",
      timeMin: defaultTimeMin.toISOString(),
      singleEvents: true,
      showDeleted: true,
      orderBy: "startTime",
      ...(pageToken && { pageToken }),
    });

    rawItems = rawItems.concat(response.data.items || []);
    pageToken = response.data.nextPageToken;
  } while (pageToken);

  const ownerEmail = (connection.accountEmail || "").toLowerCase();

  for (const event of rawItems) {
    if (!event.id) continue;

    let appointment = await Appointment.findOne({
      business: business._id,
      $or: [{ googleEventId: event.id }, { externalEventId: event.id }],
    });

    // Handle Cancelled Events
    if (event.status === "cancelled") {
      if (appointment && appointment.status !== "cancelled") {
        appointment.status = "cancelled";
        await appointment.save();
        console.log(
          `[Google Sync] Event cancelled via webhook/sync: ${event.id}`,
        );

        await handleAppointmentCancellation(appointment._id, business._id);
      }
      continue;
    }

    // Filter personal events & all-day blocks
    const rawDescription = event.description || "";
    const isCalendlySynced = /powered by calendly|calendly\.com/i.test(
      rawDescription,
    );
    const externalAttendees = (event.attendees || []).filter(
      (a) => a.email && a.email.toLowerCase() !== ownerEmail && !a.resource,
    );
    const hasGoogleBooking =
      /booked by/i.test(rawDescription) ||
      event.eventType === "fromAppointmentSchedule";

    const startTime = event.start?.dateTime;
    const endTime = event.end?.dateTime;
    if (!startTime || !endTime) continue;
    if (
      !isCalendlySynced &&
      !hasGoogleBooking &&
      externalAttendees.length === 0
    )
      continue;

    // Extract Appointment Name
    let appointmentName = event.summary || "Untitled Appointment";
    if (isCalendlySynced) {
      const calendlyNameMatch = rawDescription.match(
        /Event\s*Name[:\s]*([^\n\r]+)/i,
      );
      if (calendlyNameMatch && calendlyNameMatch[1])
        appointmentName = calendlyNameMatch[1].trim();
    } else {
      appointmentName = appointmentName
        .replace(/^Canceled:\s*/i, "")
        .replace(/\s*\([^)]*\)\s*$/, "")
        .trim();
    }

    // Extract Client Details & Cancel URL
    let clientEmail = "";
    let clientName = "";
    const cleanText = rawDescription.replace(/<[^>]*>/g, "");

    if (!isCalendlySynced && /booked by/i.test(cleanText)) {
      const bookedByMatch = cleanText.match(
        /Booked by\s*\n\s*([^\n\r]+)(?:\s*\n\s*([^\s\n\r]+@[^\s\n\r]+))?/i,
      );
      if (bookedByMatch) {
        if (bookedByMatch[1]) clientName = bookedByMatch[1].trim();
        if (bookedByMatch[2])
          clientEmail = bookedByMatch[2].trim().toLowerCase();
      }
    }

    if (!clientEmail && externalAttendees.length > 0)
      clientEmail = externalAttendees[0].email.toLowerCase();
    if (!clientEmail) clientEmail = `google-${event.id}@placeholder.local`;

    if (!clientName) {
      if (isCalendlySynced && event.summary?.includes(" and ")) {
        clientName = event.summary
          .replace(/^Canceled:\s*/i, "")
          .split(" and ")[0]
          .trim();
      } else if (externalAttendees[0]?.displayName) {
        clientName = externalAttendees[0].displayName;
      } else {
        clientName = clientEmail.split("@")[0];
      }
    }

    let cancelUrl = "";
    const cancelMatch =
      rawDescription.match(/Cancel:\s*(https?:\/\/[^\s]+)/i) ||
      rawDescription.match(
        /(https?:\/\/calendly\.com\/cancellations\/[^\s]+)/i,
      );
    if (cancelMatch && cancelMatch[1]) cancelUrl = cancelMatch[1].trim();

    // 1. Try extracting a Google Appointment Schedule URL directly from the event
    let bookingUrl = "";
    const bookingMatch = rawDescription.match(
      /https:\/\/(?:calendar\.google\.com\/calendar\/appointments\/schedules\/[^\s<"']+|calendar\.app\.google\/[^\s<"']+)/i,
    );

    if (bookingMatch) {
      bookingUrl = bookingMatch[0].trim();
    } else if (
      event.source?.url &&
      /calendar\.(google\.com\/calendar\/appointments|app\.google)/i.test(
        event.source.url,
      )
    ) {
      bookingUrl = event.source.url.trim();
    }

    // 2. Fallback to CalendarConnection bookingLinks or defaultBookingUrl if not in event
    if (!bookingUrl) {
      const matchedLink = (connection.bookingLinks || []).find(
        (link) =>
          link.appointmentName.toLowerCase() === appointmentName.toLowerCase(),
      );
      bookingUrl =
        matchedLink?.bookingUrl || connection.defaultBookingUrl || "";
    }

    console.log("[Google Sync Debug]", {
      eventId: event.id,
      summary: event.summary,
      eventType: event.eventType,
      source: event.source || null,
      rawDescription,
      extractedCancelUrl: cancelUrl,
      extractedBookingUrl: bookingUrl,
    });

    if (!appointment) {
      await Appointment.create({
        business: business._id,
        clientName: clientName,
        clientEmail: clientEmail,
        appointmentName,
        startTime: new Date(startTime),
        endTime: new Date(endTime),
        status: /^Canceled:/i.test(event.summary || "")
          ? "cancelled"
          : "booked",
        source: isCalendlySynced ? "calendly" : "google_calendar",
        externalEventId: event.id,
        googleEventId: event.id,
        cancelUrl,
        bookingUrl,
        notes: rawDescription.trim(),
      });
    }
  }

  connection.lastSyncedAt = new Date();
  await connection.save();
};

export const renewExpiringGoogleWebhooks = async () => {
  const threshold = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours ahead

  const expiringConnections = await CalendarConnection.find({
    provider: "google",
    status: "active",
    $or: [
      { webhookExpiration: { $lte: threshold } },
      { webhookExpiration: { $exists: false } },
      { webhookExpiration: null },
      { webhookChannelId: { $exists: false } },
      { webhookChannelId: null },
    ],
  });

  let renewed = 0;
  let failed = 0;

  for (const conn of expiringConnections) {
    try {
      await watchGoogleCalendar(conn.business);
      renewed += 1;
    } catch (err) {
      failed += 1;
      console.error(
        `[Webhook Renewal Failed] business: ${conn.business}`,
        err.message,
      );
    }
  }

  console.log(
    `[Webhook Renewal Summary] checked: ${expiringConnections.length}, renewed: ${renewed}, failed: ${failed}`,
  );

  return {
    checked: expiringConnections.length,
    renewed,
    failed,
  };
};
