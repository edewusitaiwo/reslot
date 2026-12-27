import catchAsync from "../utils/catchAsync.js";
import axios from "axios";
import crypto from "crypto";
import AppError from "../utils/AppError.js";
import Business from "../models/Business.js";
import Schedule from "../models/Schedule.js";
import CalendarConnection from "../models/CalendarConnection.js";
import Appointment from "../models/Appointment.js";
import {
  exchangeCalendlyCodeForToken,
  getCalendlyUser,
  registerCalendlyWebhook,
} from "../services/calendyService.service.js";
import { decryptToken, encryptToken } from "../utils/encryption.js";
import OAuthPkceState from "../models/oauthPkceState.js";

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

export const pkceStore = new Map();

export const redirectToCalendly = catchAsync(async (req, res, next) => {
  const clientId = process.env.CALENDLY_CLIENT_ID;
  const redirectUri = process.env.CALENDLY_REDIRECT_URI;

  if (!clientId || !redirectUri) {
    return next(
      new AppError("Calendly OAuth credentials are not configured", 500),
    );
  }

  const state = req.user._id.toString();

  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");

  await OAuthPkceState.findOneAndUpdate(
    { state },
    { state, userId: req.user._id, codeVerifier, createdAt: new Date() },
    { upsert: true, new: true },
  );

  const authUrl = `${CALENDLY_AUTH_BASE}/oauth/authorize?client_id=${clientId}&response_type=code&redirect_uri=${encodeURIComponent(
    redirectUri,
  )}&state=${state}&code_challenge=${codeChallenge}&code_challenge_method=S256`;

  res.status(200).json({
    success: true,
    authUrl,
  });
});

export const handleCalendlyCallback = catchAsync(async (req, res, next) => {
  if (req.method === "HEAD") {
    return res.sendStatus(200);
  }

  const { code, state: userId, error: oauthError } = req.query;
  const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";

  if (oauthError || !code) {
    return res.redirect(
      `${frontendUrl}/dashboard?calendly=error&message=Authorization+denied+or+missing`,
    );
  }

  // Read without deleting yet so HEAD/prefetch requests don't wipe the PKCE verifier
  const pkceDoc = await OAuthPkceState.findOne({ state: userId });
  const codeVerifier = pkceDoc?.codeVerifier;

  if (!codeVerifier) {
    return res.redirect(
      `${frontendUrl}/dashboard?calendly=error&message=PKCE+session+expired`,
    );
  }

  try {
    // Exchange auth code + PKCE code_verifier for tokens
    const tokenData = await exchangeCalendlyCodeForToken(code, codeVerifier);
    const { access_token, refresh_token, expires_in } = tokenData;
    const tokenExpiresAt = new Date(Date.now() + expires_in * 1000);

    // Consume PKCE state only after a successful token exchange
    await OAuthPkceState.deleteOne({ _id: pkceDoc._id });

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

  // 1. Fetch Calendly Event Types to get their public scheduling_url automatically
  const bookingUrlByEventTypeUri = new Map();
  const bookingUrlByName = new Map();

  try {
    const eventTypesRes = await calendlyGetWithRefresh(
      connection,
      "/event_types",
      {
        organization: orgUri,
        count: 100,
      },
    );

    const eventTypes = eventTypesRes.data?.collection || [];
    for (const et of eventTypes) {
      if (!et.name) continue;

      const cleanName = et.name.trim();
      const schedulingUrl = (et.scheduling_url || "").trim();

      if (et.uri && schedulingUrl) {
        bookingUrlByEventTypeUri.set(et.uri, schedulingUrl);
      }
      if (schedulingUrl) {
        bookingUrlByName.set(cleanName.toLowerCase(), schedulingUrl);
      }

      // Upsert into Schedule model so all Calendly schedules & links are stored in DB
      await Schedule.findOneAndUpdate(
        {
          business: business._id,
          provider: "calendly",
          appointmentName: cleanName,
        },
        {
          $set: {
            durationMinutes: et.duration || 30,
            isActive: et.active !== false,
            ...(schedulingUrl && { bookingUrl: schedulingUrl }),
          },
          $setOnInsert: {
            calendarId: orgUri,
            location: "",
          },
        },
        { upsert: true, returnDocument: "after" },
      );
    }
  } catch (err) {
    console.warn("[Calendly Sync] Could not fetch event_types:", err.message);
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

    const appointmentName = (event.name || "Calendly Meeting").trim();
    const durationMinutes = Math.max(
      1,
      Math.round(
        (new Date(event.end_time) - new Date(event.start_time)) / 60000,
      ),
    );

    // Resolve bookingUrl from Calendly event_types map, or fall back to Schedule in DB
    let bookingUrl =
      (event.event_type && bookingUrlByEventTypeUri.get(event.event_type)) ||
      bookingUrlByName.get(appointmentName.toLowerCase()) ||
      "";

    const schedule = await Schedule.findOneAndUpdate(
      {
        business: business._id,
        provider: "calendly",
        appointmentName,
      },
      {
        $set: {
          durationMinutes,
          ...(bookingUrl && { bookingUrl }),
        },
        $setOnInsert: {
          calendarId: orgUri,
          bookingUrl: "",
          isActive: true,
        },
      },
      { upsert: true, new: true },
    );

    if (!bookingUrl && schedule?.bookingUrl) {
      bookingUrl = schedule.bookingUrl;
    }

    const appointmentPayload = {
      business: business._id,
      clientName: invitee?.name || "Calendly Invitee",
      clientEmail: (invitee?.email || "").toLowerCase().trim(),
      appointmentName,
      startTime: new Date(event.start_time),
      endTime: new Date(event.end_time),
      status: event.status === "active" ? "booked" : "cancelled",
      source: "calendly",
      externalEventId,
      cancelUrl: invitee?.cancel_url || "",
      bookingUrl,
      notes: event.description_plain || "",
    };

    const savedAppointment = await Appointment.findOneAndUpdate(
      { business: business._id, externalEventId },
      { $set: appointmentPayload },
      { returnDocument: "after", upsert: true, setDefaultsOnInsert: true },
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
