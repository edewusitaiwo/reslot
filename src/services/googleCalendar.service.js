import { google } from "googleapis";
import CalendarConnection from "../models/CalendarConnection.js";
import { createGoogleOAuthClient } from "../config/googleAuth.js";
import { decryptToken } from "../utils/encryption.js";

export const syncAppointmentToGoogle = async (businessId, appointmentData) => {
  const connection = await CalendarConnection.findOne({
    business: businessId,
    provider: "google",
    status: "active",
  }).select("+accessToken +refreshToken");

  if (!connection || !connection.selectedCalendarId) {
    return null;
  }

  const oauth2Client = createGoogleOAuthClient();

  const accessToken = connection.getDecryptedAccessToken();
  const refreshToken = connection.getDecryptedRefreshToken();

  oauth2Client.setCredentials({
    access_token: accessToken,
    refresh_token: refreshToken,
  });

  const calendar = google.calendar({ version: "v3", auth: oauth2Client });

  const eventPayload = {
    summary:
      appointmentData.title ||
      `Appointment with ${appointmentData.customerName}`,
    description: `Service: ${appointmentData.serviceName}\nPhone: ${appointmentData.customerPhone}\nNotes: ${appointmentData.notes || "None"}`,
    start: {
      dateTime: appointmentData.startTime,
      timeZone: "Africa/Lagos",
    },
    end: {
      dateTime: appointmentData.endTime,
      timeZone: "Africa/Lagos",
    },
  };

  const response = await calendar.events.insert({
    calendarId: connection.selectedCalendarId,
    resource: eventPayload,
  });

  return response.data.id;
};

export const updateGoogleCalendarEvent = async (
  businessId,
  googleEventId,
  appointmentData,
) => {
  if (!googleEventId) return null;

  const connection = await CalendarConnection.findOne({
    business: businessId,
    provider: "google",
    status: "active",
  }).select("+accessToken +refreshToken");

  if (!connection || !connection.selectedCalendarId) return null;

  const oauth2Client = createGoogleOAuthClient();
  oauth2Client.setCredentials({
    access_token: connection.getDecryptedAccessToken(),
    refresh_token: connection.getDecryptedRefreshToken(),
  });

  const calendar = google.calendar({ version: "v3", auth: oauth2Client });

  const eventPayload = {
    summary:
      appointmentData.title || `Appointment: ${appointmentData.serviceName}`,
    description: `Service: ${appointmentData.serviceName}\nPhone: ${appointmentData.customerPhone}\nNotes: ${appointmentData.notes || "None"}`,
    start: {
      dateTime: appointmentData.startTime,
      timeZone: "Africa/Lagos",
    },
    end: {
      dateTime: appointmentData.endTime,
      timeZone: "Africa/Lagos",
    },
  };

  const response = await calendar.events.patch({
    calendarId: connection.selectedCalendarId,
    eventId: googleEventId,
    resource: eventPayload,
  });

  return response.data.id;
};

export const deleteGoogleCalendarEvent = async (businessId, googleEventId) => {
  if (!googleEventId) return false;

  const connection = await CalendarConnection.findOne({
    business: businessId,
    provider: "google",
    status: "active",
  }).select("+accessToken +refreshToken");

  if (!connection || !connection.selectedCalendarId) return false;

  const oauth2Client = createGoogleOAuthClient();
  oauth2Client.setCredentials({
    access_token: connection.getDecryptedAccessToken(),
    refresh_token: connection.getDecryptedRefreshToken(),
  });

  const calendar = google.calendar({ version: "v3", auth: oauth2Client });

  await calendar.events.delete({
    calendarId: connection.selectedCalendarId,
    eventId: googleEventId,
  });

  return true;
};

export const watchGoogleCalendar = async (businessId) => {
  const connection = await CalendarConnection.findOne({
    business: businessId,
    provider: "google",
  }).select("+accessToken +refreshToken");

  if (!connection || connection.status !== "active") {
    console.warn(
      `[Google Webhook] Skipping watch; no active connection for business: ${businessId}`,
    );
    return;
  }

  const oauth2Client = createGoogleOAuthClient();
  oauth2Client.setCredentials({
    access_token: decryptToken(connection.accessToken),
    refresh_token: decryptToken(connection.refreshToken),
  });

  const calendarApi = google.calendar({ version: "v3", auth: oauth2Client });

  if (connection.webhookChannelId && connection.webhookResourceId) {
    try {
      await calendarApi.channels.stop({
        requestBody: {
          id: connection.webhookChannelId,
          resourceId: connection.webhookResourceId,
        },
      });
    } catch (err) {
      console.warn(
        "[Google Webhook] Previous channel stop skipped:",
        err.message,
      );
    }
  }

  const channelId = `reslot-sync-${businessId}-${Date.now()}`;

  const response = await calendarApi.events.watch({
    calendarId: connection.selectedCalendarId || "primary",
    requestBody: {
      id: channelId,
      type: "web_hook",
      address: `${process.env.BACKEND_URL}/api/calendars/webhook`,
    },
  });

  connection.webhookChannelId = channelId;
  connection.webhookResourceId = response.data.resourceId;
  connection.webhookExpiration = response.data.expiration
    ? new Date(parseInt(response.data.expiration, 10))
    : undefined;

  await connection.save();

  console.log(
    `[Google Webhook] Watch channel established for business: ${businessId} | channelId: ${connection.webhookChannelId}`,
  );
};

export const checkGoogleScheduleAvailability = async ({
  businessId,
  schedule, // Schedule document from MongoDB
  windowStart,
  windowEnd,
  timeZone,
}) => {
  const connection = await CalendarConnection.findOne({
    business: businessId,
    provider: "google",
    status: "active",
  }).select("+accessToken +refreshToken");

  if (!connection) {
    throw new Error(
      `No active Google Calendar connection for business: ${businessId}`,
    );
  }

  const oauth2Client = createGoogleOAuthClient();
  oauth2Client.setCredentials({
    access_token: connection.getDecryptedAccessToken(),
    refresh_token: connection.getDecryptedRefreshToken(),
  });

  const calendar = google.calendar({ version: "v3", auth: oauth2Client });
  const calendarId =
    schedule.calendarId || connection.selectedCalendarId || "primary";
  const minMs = (schedule.durationMinutes || 30) * 60 * 1000;

  let resolvedTimeZone = timeZone || schedule.timezone;
  if (!resolvedTimeZone) {
    const metaRes = await calendar.calendars.get({ calendarId });
    resolvedTimeZone = metaRes.data?.timeZone || "UTC";
  }

  const { data } = await calendar.freebusy.query({
    requestBody: {
      timeMin: new Date(windowStart).toISOString(),
      timeMax: new Date(windowEnd).toISOString(),
      timeZone: resolvedTimeZone,
      items: [{ id: calendarId }],
    },
  });

  const busy = data.calendars?.[calendarId]?.busy || [];

  const startMs = new Date(windowStart).getTime();
  const endMs = new Date(windowEnd).getTime();

  const intervals = busy
    .map((b) => ({
      start: Math.max(new Date(b.start).getTime(), startMs),
      end: Math.min(new Date(b.end).getTime(), endMs),
    }))
    .filter((i) => i.end > i.start)
    .sort((a, b) => a.start - b.start);

  // Merge overlapping/adjacent busy blocks
  const merged = [];
  for (const interval of intervals) {
    const last = merged[merged.length - 1];
    if (last && interval.start <= last.end) {
      last.end = Math.max(last.end, interval.end);
    } else {
      merged.push({ ...interval });
    }
  }

  // Find remaining free gaps >= schedule.durationMinutes
  const freeSlots = [];
  let cursor = startMs;

  for (const interval of merged) {
    if (interval.start - cursor >= minMs) {
      freeSlots.push({
        start: new Date(cursor).toISOString(),
        end: new Date(interval.start).toISOString(),
      });
    }
    cursor = Math.max(cursor, interval.end);
  }

  if (endMs - cursor >= minMs) {
    freeSlots.push({
      start: new Date(cursor).toISOString(),
      end: new Date(endMs).toISOString(),
    });
  }

  return {
    scheduleId: schedule._id,
    calendarId,
    appointmentName: schedule.appointmentName,
    durationMinutes: schedule.durationMinutes || 30,
    timeZone: resolvedTimeZone,
    isFullyBooked: freeSlots.length === 0,
    freeSlots,
    busyCount: intervals.length,
  };
};
