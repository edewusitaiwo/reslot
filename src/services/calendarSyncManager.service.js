import CalendarConnection from "../models/CalendarConnection.js";
import * as googleCalendarService from "./googleCalendar.service.js";

export const syncAppointmentToActiveProvider = async (
  businessId,
  appointmentData,
) => {
  const connection = await CalendarConnection.findOne({
    business: businessId,
    status: "active",
  });

  if (!connection) return null;

  if (connection.provider === "google") {
    return await googleCalendarService.syncAppointmentToGoogle(
      businessId,
      appointmentData,
    );
  }

  return null;
};

export const updateAppointmentOnActiveProvider = async (
  businessId,
  externalEventId,
  appointmentData,
) => {
  const connection = await CalendarConnection.findOne({
    business: businessId,
    status: "active",
  });

  if (!connection || !externalEventId) return null;

  if (connection.provider === "google") {
    return await googleCalendarService.updateGoogleCalendarEvent(
      businessId,
      externalEventId,
      appointmentData,
    );
  }

  return null;
};

export const deleteAppointmentFromActiveProvider = async (
  businessId,
  externalEventId,
) => {
  const connection = await CalendarConnection.findOne({
    business: businessId,
    status: "active",
  });

  if (!connection || !externalEventId) return false;

  if (connection.provider === "google") {
    return await googleCalendarService.deleteGoogleCalendarEvent(
      businessId,
      externalEventId,
    );
  }

  return false;
};
