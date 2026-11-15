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
import { decryptToken } from "../utils/encryption.js";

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
  const { timeMin, timeMax, maxResults } = req.query;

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

  const oauth2Client = createGoogleOAuthClient();

  const decryptedAccessToken = decryptToken(connection.accessToken);
  const decryptedRefreshToken = decryptToken(connection.refreshToken);
  oauth2Client.setCredentials({
    access_token: decryptedAccessToken,
    refresh_token:
      decryptedRefreshToken !== "N/A" ? decryptedRefreshToken : undefined,
  });

  const calendarApi = google.calendar({ version: "v3", auth: oauth2Client });

  const response = await calendarApi.events.list({
    calendarId: connection.selectedCalendarId || "primary",
    timeMin: timeMin || new Date().toISOString(),
    ...(timeMax && { timeMax }),
    maxResults: maxResults ? parseInt(maxResults, 10) : 50,
    singleEvents: true,
    orderBy: "startTime",
  });

  const events = (response.data.items || []).map((event) => ({
    externalEventId: event.id,
    serviceName: event.summary || "Untitled Event",
    startTime: event.start.dateTime || event.start.date,
    endTime: event.end.dateTime || event.end.date,
    status: event.status === "cancelled" ? "cancelled" : "booked",
    description: event.description || "",
    creator: event.creator?.email || "",
  }));

  connection.lastSyncedAt = new Date();
  await connection.save();

  res.status(200).json({
    success: true,
    results: events.length,
    data: {
      calendarId: connection.selectedCalendarId || "primary",
      events,
    },
  });
});
