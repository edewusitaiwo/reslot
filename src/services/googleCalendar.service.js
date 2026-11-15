import { google } from "googleapis";
import CalendarConnection from "../models/CalendarConnection.js";
import { createGoogleOAuthClient } from "../config/googleAuth.js";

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
