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
