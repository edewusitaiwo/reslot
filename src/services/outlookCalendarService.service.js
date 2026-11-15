import axios from "axios";
import CalendarConnection from "../models/CalendarConnection.js";

const MICROSOFT_GRAPH_API = "https://graph.microsoft.com/v1.0";

const getOutlookClient = async (businessId) => {
  const connection = await CalendarConnection.findOne({
    business: businessId,
    provider: "outlook",
    status: "active",
  }).select("+accessToken +refreshToken");

  if (!connection || !connection.selectedCalendarId) {
    throw new Error(
      "No active Microsoft Outlook calendar connection found for this business.",
    );
  }

  let accessToken = connection.getDecryptedAccessToken();

  return axios.create({
    baseURL: MICROSOFT_GRAPH_API,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
  });
};

export const syncAppointmentToOutlook = async (businessId, appointmentData) => {
  try {
    const api = await getOutlookClient(businessId);
    const connection = await CalendarConnection.findOne({
      business: businessId,
      provider: "outlook",
    });

    const eventPayload = {
      subject: `Appointment: ${appointmentData.serviceName}`,
      body: {
        contentType: "Text",
        content: `Service: ${appointmentData.serviceName}\nPhone: ${appointmentData.customerPhone}\nNotes: ${appointmentData.notes || "None"}`,
      },
      start: {
        dateTime: appointmentData.startTime,
        timeZone: "UTC",
      },
      end: {
        dateTime: appointmentData.endTime,
        timeZone: "UTC",
      },
    };

    const calendarIdEndpoint =
      connection.selectedCalendarId === "primary"
        ? "/me/calendar/events"
        : `/me/calendars/${connection.selectedCalendarId}/events`;

    const response = await api.post(calendarIdEndpoint, eventPayload);
    return response.data.id;
  } catch (error) {
    console.error(
      "Outlook Calendar sync failed:",
      error.response?.data || error.message,
    );
    throw new Error("Failed to sync appointment with Microsoft Outlook");
  }
};

export const updateOutlookCalendarEvent = async (
  businessId,
  externalEventId,
  appointmentData,
) => {
  if (!externalEventId) return null;
  try {
    const api = await getOutlookClient(businessId);
    const connection = await CalendarConnection.findOne({
      business: businessId,
      provider: "outlook",
    });

    const eventPayload = {
      subject: `Appointment: ${appointmentData.serviceName}`,
      body: {
        contentType: "Text",
        content: `Service: ${appointmentData.serviceName}\nPhone: ${appointmentData.customerPhone}\nNotes: ${appointmentData.notes || "None"}`,
      },
      start: {
        dateTime: appointmentData.startTime,
        timeZone: "UTC",
      },
      end: {
        dateTime: appointmentData.endTime,
        timeZone: "UTC",
      },
    };

    const calendarIdEndpoint =
      connection.selectedCalendarId === "primary"
        ? `/me/calendar/events/${externalEventId}`
        : `/me/calendars/${connection.selectedCalendarId}/events/${externalEventId}`;

    const response = await api.patch(calendarIdEndpoint, eventPayload);
    return response.data.id;
  } catch (error) {
    console.error(
      "Outlook Calendar update failed:",
      error.response?.data || error.message,
    );
    return null;
  }
};

export const deleteOutlookCalendarEvent = async (
  businessId,
  externalEventId,
) => {
  if (!externalEventId) return false;
  try {
    const api = await getOutlookClient(businessId);
    const connection = await CalendarConnection.findOne({
      business: businessId,
      provider: "outlook",
    });

    const calendarIdEndpoint =
      connection.selectedCalendarId === "primary"
        ? `/me/calendar/events/${externalEventId}`
        : `/me/calendars/${connection.selectedCalendarId}/events/${externalEventId}`;

    await api.delete(calendarIdEndpoint);
    return true;
  } catch (error) {
    console.error(
      "Outlook Calendar delete failed:",
      error.response?.data || error.message,
    );
    return false;
  }
};
