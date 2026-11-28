import crypto from "crypto";
import catchAsync from "../utils/catchAsync.js";
import axios from "axios";
import AppError from "../utils/AppError.js";
import Business from "../models/Business.js";
import CalendarConnection from "../models/CalendarConnection.js";
import Appointment from "../models/Appointment.js";
import {
  exchangeCalendlyCodeForToken,
  getCalendlyUser,
  registerCalendlyWebhook,
} from "../services/calendyService.service.js";
import { decryptToken, encryptToken } from "../utils/encryption.js";
import { handleAppointmentCancellation } from "../services/recoveryEngine.service.js";

const CALENDLY_AUTH_BASE = "https://auth.calendly.com";
const CALENDLY_API_BASE = "https://api.calendly.com";

export const refreshCalendlyAccessToken = async (connection) => {
  const decryptedRefreshToken = decryptToken(connection.refreshToken);

  if (!decryptedRefreshToken || decryptedRefreshToken === "N/A") {
    throw new AppError(
      "Calendly refresh token missing. Please reconnect Calendly.",
      401,
    );
  }

  const params = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: process.env.CALENDLY_CLIENT_ID,
    client_secret: process.env.CALENDLY_CLIENT_SECRET,
    refresh_token: decryptedRefreshToken,
  });

  try {
    const tokenRes = await axios.post(
      `${CALENDLY_AUTH_BASE}/oauth/token`,
      params.toString(),
      {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
      },
    );

    const { access_token, refresh_token, expires_in } = tokenRes.data;

    connection.accessToken = encryptToken(access_token);
    if (refresh_token) {
      connection.refreshToken = encryptToken(refresh_token);
    }
    connection.tokenExpiresAt = new Date(
      Date.now() + (expires_in || 7200) * 1000,
    );
    await connection.save();

    return access_token;
  } catch (err) {
    console.error(
      "[Calendly OAuth Refresh Failed]:",
      err.response?.data || err.message,
    );
    throw new AppError(
      err.response?.data?.error_description ||
        err.response?.data?.error ||
        "Failed to refresh Calendly token. Please reconnect Calendly.",
      401,
    );
  }
};

export const getValidCalendlyAccessToken = async (connection) => {
  const currentAccessToken = connection.accessToken
    ? decryptToken(connection.accessToken)
    : null;

  const isExpired =
    !connection.tokenExpiresAt ||
    new Date(connection.tokenExpiresAt).getTime() - Date.now() < 60 * 1000;

  if (!currentAccessToken && connection.refreshToken) {
    return await refreshCalendlyAccessToken(connection);
  }

  if (isExpired && currentAccessToken) {
    try {
      return await refreshCalendlyAccessToken(connection);
    } catch {
      // Fallback to existing accessToken; caller will retry refresh if Calendly returns 401
      return currentAccessToken;
    }
  }

  return currentAccessToken;
};

const calendlyGetWithRefresh = async (connection, url, params = {}) => {
  let accessToken = await getValidCalendlyAccessToken(connection);

  const runRequest = (token) =>
    axios.get(`${CALENDLY_API_BASE}${url}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      params,
    });

  try {
    return await runRequest(accessToken);
  } catch (err) {
    if (err.response?.status === 401) {
      accessToken = await refreshCalendlyAccessToken(connection);
      return await runRequest(accessToken);
    }
    throw err;
  }
};

export const redirectToCalendly = catchAsync(async (req, res, next) => {
  const clientId = process.env.CALENDLY_CLIENT_ID;
  const redirectUri = process.env.CALENDLY_REDIRECT_URI;

  if (!clientId || !redirectUri) {
    return next(
      new AppError("Calendly OAuth credentials are not configured", 500),
    );
  }

  const state = req.user._id.toString();

  const authUrl = `${CALENDLY_AUTH_BASE}/oauth/authorize?client_id=${clientId}&response_type=code&redirect_uri=${encodeURIComponent(
    redirectUri,
  )}&state=${state}`;

  res.status(200).json({
    success: true,
    authUrl,
  });
});

export const handleCalendlyCallback = catchAsync(async (req, res, next) => {
  const { code, state: userId, error: oauthError } = req.query;
  const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";

  if (oauthError || !code) {
    return res.redirect(
      `${frontendUrl}/dashboard?calendly=error&message=Authorization+denied+or+missing`,
    );
  }

  try {
    // Exchange auth code for tokens
    const tokenData = await exchangeCalendlyCodeForToken(code);
    const { access_token, refresh_token, expires_in } = tokenData;
    const tokenExpiresAt = new Date(Date.now() + expires_in * 1000);

    // Fetch user profile & organization URI
    const calendlyUser = await getCalendlyUser(access_token);
    const accountEmail = calendlyUser.email?.toLowerCase();
    const organizationUri = calendlyUser.current_organization;

    // Find the business profile
    const business = await Business.findOne({ owner: userId });
    if (!business) {
      return res.redirect(
        `${frontendUrl}/dashboard?calendly=error&message=Business+profile+not+found`,
      );
    }

    // Auto-register live webhook URL
    const baseUrl =
      process.env.BACKEND_URL?.replace(/\/$/, "") || "http://localhost:9000";
    const webhookUrl = `${baseUrl}/api/calendlys/webhook`;

    let webhookSubscriptionId = null;
    try {
      const webhook = await registerCalendlyWebhook(
        access_token,
        organizationUri,
        webhookUrl,
      );
      webhookSubscriptionId = webhook.uri;
    } catch (webhookErr) {
      console.error(
        "[Calendly OAuth] Webhook auto-registration warning:",
        webhookErr.message,
      );
    }

    // Upsert CalendarConnection
    let connection = await CalendarConnection.findOne({
      business: business._id,
      provider: "calendly",
    });

    const connectionPayload = {
      business: business._id,
      provider: "calendly",
      accountEmail,
      accessToken: access_token,
      refreshToken: refresh_token || "N/A",
      tokenExpiresAt,
      status: "active",
      selectedCalendarId: organizationUri,
      syncMetadata: { organizationUri, webhookSubscriptionId },
    };

    if (connection) {
      Object.assign(connection, connectionPayload);
      await connection.save();
    } else {
      connection = await CalendarConnection.create(connectionPayload);
    }

    console.log(
      `[Calendly OAuth] Successfully connected business ${business._id}`,
    );

    return res.redirect(`${frontendUrl}/dashboard?calendly=success`);
  } catch (err) {
    console.error("[Calendly OAuth Callback Error]:", err.message);
    return res.redirect(
      `${frontendUrl}/dashboard?calendly=error&message=Token+exchange+failed`,
    );
  }
});

export const getBusinessAppointments = catchAsync(async (req, res, next) => {
  // Find the business owned by the currently authenticated user
  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("Business profile not found", 404));
  }

  // Fetch all appointments for this business, populated with client info
  const appointments = await Appointment.find({ business: business._id })
    .populate("client", "name email phone")
    .sort({ startTime: 1 }); // Sorted chronologically

  res.status(200).json({
    success: true,
    count: appointments.length,
    data: appointments,
  });
});

export const getCalendlyCalendarEvents = catchAsync(async (req, res, next) => {
  const { timeMin, timeMax, status = "active", pageToken } = req.query;

  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const connection = await CalendarConnection.findOne({
    business: business._id,
    provider: "calendly",
  }).select("+accessToken +refreshToken");

  if (!connection || connection.status !== "active") {
    return next(
      new AppError(
        "No active Calendly connection found for this business",
        404,
      ),
    );
  }

  const orgUri = connection.syncMetadata?.organizationUri;
  if (!orgUri) {
    return next(
      new AppError(
        "Calendly organization URI missing in connection metadata",
        400,
      ),
    );
  }

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const params = {
    organization: orgUri,
    status,
    count: 100,
    ...(timeMin && { min_start_time: timeMin }),
    ...(timeMax && { max_start_time: timeMax }),
    ...(pageToken && { page_token: pageToken }),
  };

  const response = await calendlyGetWithRefresh(
    connection,
    "/scheduled_events",
    params,
  );

  // Exclude events already saved through Google Calendar
  const googleCalendarAppointments = await Appointment.find({
    business: business._id,
    source: "google_calendar",
  }).select("externalEventId googleEventId startTime endTime");

  const googleIds = new Set(
    googleCalendarAppointments
      .flatMap((appt) => [appt.externalEventId, appt.googleEventId])
      .filter(Boolean),
  );

  const googleSlots = new Set(
    googleCalendarAppointments
      .filter((appt) => appt.startTime && appt.endTime)
      .map(
        (appt) =>
          `${new Date(appt.startTime).toISOString()}_${new Date(appt.endTime).toISOString()}`,
      ),
  );

  const rawEvents = response.data.collection || [];
  const savedAppointments = [];

  for (const event of rawEvents) {
    // Only include events created/added in the last 30 days
    const createdAt = event.created_at ? new Date(event.created_at) : null;
    if (!createdAt || createdAt < thirtyDaysAgo) {
      continue;
    }

    const externalEventId = event.uri.split("/").pop();
    const startIso = new Date(event.start_time).toISOString();
    const endIso = new Date(event.end_time).toISOString();
    const slotKey = `${startIso}_${endIso}`;

    if (googleIds.has(externalEventId) || googleSlots.has(slotKey)) {
      continue;
    }

    let invitee = null;
    try {
      const inviteesRes = await calendlyGetWithRefresh(
        connection,
        `/scheduled_events/${externalEventId}/invitees`,
        { count: 1 },
      );
      invitee = inviteesRes.data?.collection?.[0] || null;
    } catch {
      invitee = null;
    }

    const appointmentPayload = {
      business: business._id,
      clientName: invitee?.name || "Calendly Invitee",
      clientEmail: (invitee?.email || "").toLowerCase().trim(),
      appointmentName: event.name || "Calendly Meeting",
      startTime: new Date(event.start_time),
      endTime: new Date(event.end_time),
      status: event.status === "active" ? "booked" : "cancelled",
      source: "calendly",
      externalEventId,
      cancelUrl: invitee?.cancel_url || "",
      notes: event.description_plain || "",
    };

    const savedAppointment = await Appointment.findOneAndUpdate(
      { business: business._id, externalEventId },
      { $set: appointmentPayload },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    );

    savedAppointments.push(savedAppointment);
  }

  connection.lastSyncedAt = new Date();
  await connection.save();

  res.status(200).json({
    success: true,
    results: savedAppointments.length,
    nextPageToken: response.data.pagination?.next_page_token || null,
    data: {
      organizationUri: orgUri,
      events: savedAppointments,
    },
  });
});
