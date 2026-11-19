import crypto from "crypto";
import catchAsync from "../utils/catchAsync.js";
import axios from "axios";
import AppError from "../utils/AppError.js";
import Business from "../models/Business.js";
import CalendarConnection from "../models/CalendarConnection.js";
import Client from "../models/Client.js";
import Appointment from "../models/Appointment.js";
import {
  exchangeCalendlyCodeForToken,
  getCalendlyUser,
  registerCalendlyWebhook,
} from "../services/calendyService.service.js";
import { decryptToken } from "../utils/encryption.js";
import { handleAppointmentCancellation } from "../services/recoveryEngine.service.js";

const CALENDLY_AUTH_BASE = "https://auth.calendly.com";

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
  const { timeMin, timeMax } = req.query;

  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const connection = await CalendarConnection.findOne({
    business: business._id,
    provider: "calendly",
  }).select("+accessToken");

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

  const decryptedAccessToken = decryptToken(connection.accessToken);

  const response = await axios.get(
    "https://api.calendly.com/scheduled_events",
    {
      headers: {
        Authorization: `Bearer ${decryptedAccessToken}`,
        "Content-Type": "application/json",
      },
      params: {
        organization: orgUri,
        min_start_time: timeMin || new Date().toISOString(),
        ...(timeMax && { max_start_time: timeMax }),
        status: "active",
      },
    },
  );

  const events = (response.data.collection || []).map((event) => ({
    externalEventId: event.uri.split("/").pop(),
    serviceName: event.name || "Calendly Meeting",
    startTime: event.start_time,
    endTime: event.end_time,
    status: event.status === "active" ? "booked" : event.status,
    description: event.description_plain || "",
    creator:
      event.event_memberships?.[0]?.user_email || connection.accountEmail,
  }));

  connection.lastSyncedAt = new Date();
  await connection.save();

  res.status(200).json({
    success: true,
    results: events.length,
    data: {
      organizationUri: orgUri,
      events,
    },
  });
});
