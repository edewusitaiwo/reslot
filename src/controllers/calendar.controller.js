import crypto from "crypto";
import { google } from "googleapis";
import Business from "../models/Business.js";
import CalendarConnection from "../models/CalendarConnection.js";
import {
  createGoogleOAuthClient,
  GOOGLE_CALENDAR_SCOPES,
} from "../config/googleAuth.js";
import catchAsync from "../utils/catchAsync.js";
import AppError from "../utils/AppError.js";
import Appointment from "../models/Appointment.js";
import {
  renewExpiringGoogleWebhooks,
  syncGoogleCalendarEventsForBusiness,
} from "../helpers/google.helper.js";
import { watchGoogleCalendar } from "../services/googleCalendar.service.js";
import Schedule from "../models/Schedule.js";
import { getGoogleCalendarAvailability } from "../helpers/schedule.helper.js";

export const oauthStateStore = new Map();

export const initiateGoogleAuth = catchAsync(async (req, res, next) => {
  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const stateToken = crypto.randomBytes(32).toString("hex");

  oauthStateStore.set(stateToken, {
    businessId: business._id.toString(),
    createdAt: Date.now(),
  });

  for (const [key, value] of oauthStateStore.entries()) {
    if (Date.now() - value.createdAt > 10 * 60 * 1000) {
      oauthStateStore.delete(key);
    }
  }

  const oauth2Client = createGoogleOAuthClient();

  const authUrl = oauth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: GOOGLE_CALENDAR_SCOPES,
    state: stateToken,
    include_granted_scopes: true,
  });

  res.status(200).json({
    success: true,
    message: "Google authorization URL generated successfully",
    data: {
      authUrl,
    },
  });
});

export const googleAuthCallback = catchAsync(async (req, res, next) => {
  const { code, state, error } = req.query;

  if (error) {
    return res.status(400).json({
      success: false,
      message: `Google authorization failed or was denied: ${error}`,
    });
  }

  if (!code || !state) {
    return next(
      new AppError("Authorization code or state parameter is missing", 400),
    );
  }

  const storedStateData = oauthStateStore.get(state);
  if (!storedStateData) {
    return next(
      new AppError(
        "Invalid or expired OAuth state parameter. Please try connecting again.",
        400,
      ),
    );
  }

  oauthStateStore.delete(state);

  if (Date.now() - storedStateData.createdAt > 10 * 60 * 1000) {
    return next(
      new AppError(
        "OAuth state has expired. Please try connecting again.",
        400,
      ),
    );
  }

  const { businessId } = storedStateData;

  const oauth2Client = createGoogleOAuthClient();
  const { tokens } = await oauth2Client.getToken(code);
  oauth2Client.setCredentials(tokens);

  if (!tokens.access_token || !tokens.refresh_token) {
    return next(
      new AppError(
        "Failed to retrieve refresh token from Google. Please revoke app access in your Google account and try again.",
        400,
      ),
    );
  }

  const googleUser = google.oauth2({ version: "v2", auth: oauth2Client });
  const userInfo = await googleUser.userinfo.get();
  const accountEmail = userInfo.data.email;

  const tokenExpiresAt = new Date(
    tokens.expiry_date || Date.now() + 3600 * 1000,
  );

  let calendarConnection = await CalendarConnection.findOne({
    business: businessId,
    provider: "google",
  });

  if (calendarConnection) {
    calendarConnection.accountEmail = accountEmail;
    calendarConnection.accessToken = tokens.access_token;
    calendarConnection.refreshToken = tokens.refresh_token;
    calendarConnection.tokenExpiresAt = tokenExpiresAt;
    calendarConnection.status = "active";
    calendarConnection.lastSyncedAt = new Date();
  } else {
    calendarConnection = new CalendarConnection({
      business: businessId,
      provider: "google",
      accountEmail,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      tokenExpiresAt,
      status: "active",
      lastSyncedAt: new Date(),
    });
  }

  await calendarConnection.save();

  res.status(200).json({
    success: true,
    message: "Google Calendar connected successfully!",
    data: {
      provider: calendarConnection.provider,
      accountEmail: calendarConnection.accountEmail,
      status: calendarConnection.status,
    },
  });
});

export const getCalendarStatus = catchAsync(async (req, res, next) => {
  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const connection = await CalendarConnection.findOne({
    business: business._id,
    provider: "google",
  });
  if (!connection) {
    return res.status(200).json({
      success: true,
      data: {
        isConnected: false,
        connection: null,
      },
    });
  }

  res.status(200).json({
    success: true,
    data: {
      isConnected: connection.status === "active",
      connection: {
        provider: connection.provider,
        accountEmail: connection.accountEmail,
        selectedCalendarId: connection.selectedCalendarId,
        status: connection.status,
        lastSyncedAt: connection.lastSyncedAt,
        createdAt: connection.createdAt,
      },
    },
  });
});

export const listGoogleCalendars = catchAsync(async (req, res, next) => {
  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const connection = await CalendarConnection.findOne({
    business: business._id,
    provider: "google",
  }).select("+accessToken +refreshToken");

  if (!connection || connection.status !== "active") {
    return next(
      new AppError(
        "No active Google Calendar connection found for this business",
        404,
      ),
    );
  }

  const accessToken = connection.getDecryptedAccessToken();
  const refreshToken = connection.getDecryptedRefreshToken();

  const oauth2Client = createGoogleOAuthClient();
  oauth2Client.setCredentials({
    access_token: accessToken,
    refresh_token: refreshToken,
  });

  const calendarApi = google.calendar({ version: "v3", auth: oauth2Client });
  const calendarListResponse = await calendarApi.calendarList.list();

  const calendars = calendarListResponse.data.items.map((cal) => ({
    id: cal.id,
    summary: cal.summary,
    description: cal.description,
    primary: cal.primary || false,
    timeZone: cal.timeZone,
    accessRole: cal.accessRole,
  }));

  res.status(200).json({
    success: true,
    results: calendars.length,
    data: {
      calendars,
    },
  });
});

export const selectGoogleCalendar = catchAsync(async (req, res, next) => {
  const { calendarId } = req.body;
  if (!calendarId) {
    return next(new AppError("Please provide a calendarId to select", 400));
  }

  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  const connection = await CalendarConnection.findOne({
    business: business._id,
    provider: "google",
  });

  if (!connection) {
    return next(
      new AppError(
        "No Google Calendar connection found for this business",
        404,
      ),
    );
  }

  connection.selectedCalendarId = calendarId;
  await connection.save();

  res.status(200).json({
    success: true,
    message: "Selected calendar updated successfully",
    data: {
      selectedCalendarId: connection.selectedCalendarId,
    },
  });
});

export const getGoogleCalendarEvents = catchAsync(async (req, res, next) => {
  const business = await Business.findOne({ owner: req.user._id });
  if (!business) {
    return next(new AppError("No business profile found for this user", 404));
  }

  // Run the sync
  await syncGoogleCalendarEventsForBusiness(business._id);

  // Sync Google timezone & workingHours onto matching Google Schedule(s)
  const connection = await CalendarConnection.findOne({
    business: business._id,
    provider: "google",
    status: "active",
  }).select("+accessToken +refreshToken");

  if (connection) {
    const oauth2Client = createGoogleOAuthClient();
    oauth2Client.setCredentials({
      access_token: connection.getDecryptedAccessToken(),
      refresh_token: connection.getDecryptedRefreshToken(),
    });

    const schedules = await Schedule.find({
      business: business._id,
      provider: "google",
      isActive: true,
    });

    for (const schedule of schedules) {
      const calendarId =
        schedule.calendarId || connection.selectedCalendarId || "primary";

      try {
        const availability = await getGoogleCalendarAvailability(
          oauth2Client,
          calendarId,
          schedule,
        );

        await Schedule.findByIdAndUpdate(schedule._id, {
          $set: {
            calendarId,
            ...(availability.timezone && { timezone: availability.timezone }),
            workingHours: availability.workingHours,
          },
        });
      } catch (err) {
        console.warn(
          `[Google Sync] Availability sync skipped for schedule ${schedule._id}:`,
          err.message,
        );
      }
    }
  }

  // Fetch the fresh list from DB to return in Postman
  const appointments = await Appointment.find({
    business: business._id,
  }).populate("client", "name email phone");

  res.status(200).json({
    success: true,
    results: appointments.length,
    data: {
      events: appointments.map((app) => ({
        appointmentId: app._id,
        externalEventId: app.googleEventId,
        appointmentName: app.appointmentName,
        description: app.notes || "",
        startTime: app.startTime,
        endTime: app.endTime,
        status: app.status,
        source: app.source,
        cancelUrl: app.cancelUrl || "",
        bookingUrl: app.bookingUrl || "",
        client: {
          id: app.client?._id || app.client,
          name: app.clientName || app.client?.name || "",
          email: app.clientEmail || app.client?.email || "",
        },
      })),
    },
  });
});

export const setupGoogleWebhookWatch = catchAsync(async (req, res, next) => {
  // Option A: If your auth middleware sets req.user, find their business
  const business = await Business.findOne({ owner: req.user._id });

  // Option B: Or if you pass businessId in req.body
  // const { businessId } = req.body;
  // const business = await Business.findById(businessId);

  if (!business) {
    return next(new AppError("Business profile not found", 404));
  }

  // Call the watch function you created
  await watchGoogleCalendar(business._id);

  res.status(200).json({
    success: true,
    message: `Google Calendar push notifications successfully enabled for business: ${business._id}`,
  });
});

export const handleGoogleWebhook = catchAsync(async (req, res) => {
  const channelId = req.headers["x-goog-channel-id"];
  const resourceState = req.headers["x-goog-resource-state"];
  const messageNumber = req.headers["x-goog-message-number"];

  console.log("[Webhook Hit]", { channelId, resourceState, messageNumber });

  // Acknowledge Google immediately so it doesn't retry
  res.status(200).send("OK");

  if (!channelId || resourceState === "sync") {
    console.log("[Webhook Skip] Sync handshake or missing channelId");
    return;
  }

  const connection = await CalendarConnection.findOne({
    webhookChannelId: channelId,
  });

  if (!connection) {
    console.warn(
      "[Webhook Miss] No CalendarConnection for channelId:",
      channelId,
    );
    return;
  }

  console.log(
    "[Webhook Matched] Starting sync for business:",
    connection.business,
  );

  try {
    await syncGoogleCalendarEventsForBusiness(connection.business);
    console.log(
      "[Webhook Done] Sync completed for business:",
      connection.business,
    );
  } catch (err) {
    console.error("[Webhook Sync Error]:", err);
  }
});

export const triggerWebhookRenewalCron = catchAsync(async (req, res, next) => {
  const cronSecret = req.headers["x-cron-secret"];

  if (!process.env.CRON_SECRET || cronSecret !== process.env.CRON_SECRET) {
    return next(new AppError("Unauthorized cron trigger", 401));
  }

  const summary = await renewExpiringGoogleWebhooks();

  res.status(200).json({
    success: true,
    message: "Google Calendar webhook renewal job completed",
    data: summary,
  });
});
