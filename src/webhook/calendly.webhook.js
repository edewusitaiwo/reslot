import axios from "axios";
import Business from "../models/Business.js";
import CalendarConnection from "../models/CalendarConnection.js";
import Appointment from "../models/Appointment.js";
import { decryptToken, encryptToken } from "../utils/encryption.js";
import { handleAppointmentCancellation } from "../services/recoveryEngine.service.js";
import catchAsync from "../utils/catchAsync.js";
import AppError from "../utils/AppError.js";
import Schedule from "../models/Schedule.js";

const CALENDLY_API_BASE = "https://api.calendly.com";
const CALENDLY_AUTH_BASE = "https://auth.calendly.com";

const getCalendlyClient = (accessToken) =>
  axios.create({
    baseURL: CALENDLY_API_BASE,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
  });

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

  console.log(
    `[Calendly Auth] Access token refreshed for business: ${connection.business}`,
  );

  return access_token;
};

const getValidCalendlyAccessToken = async (connection) => {
  const isExpired =
    !connection.tokenExpiresAt ||
    new Date(connection.tokenExpiresAt).getTime() - Date.now() < 60 * 1000;

  if (isExpired) {
    return await refreshCalendlyAccessToken(connection);
  }

  return decryptToken(connection.accessToken);
};

export const subscribeCalendlyWebhook = async (businessId) => {
  const connection = await CalendarConnection.findOne({
    business: businessId,
    provider: "calendly",
  }).select("+accessToken +refreshToken");

  if (!connection || connection.status !== "active") {
    console.warn(
      `[Calendly Webhook] Skipping watch; no active connection for business: ${businessId}`,
    );
    return;
  }

  let accessToken = await getValidCalendlyAccessToken(connection);
  let calendlyApi = getCalendlyClient(accessToken);

  // 1. Fetch current Calendly user & organization URIs (retry once on 401)
  let organizationUri = connection.syncMetadata?.organizationUri;
  let userUri = connection.syncMetadata?.userUri;

  if (!organizationUri || !userUri) {
    try {
      const meRes = await calendlyApi.get("/users/me");
      userUri = meRes.data?.resource?.uri;
      organizationUri = meRes.data?.resource?.current_organization;
    } catch (err) {
      if (err.response?.status === 401) {
        accessToken = await refreshCalendlyAccessToken(connection);
        calendlyApi = getCalendlyClient(accessToken);
        const meRes = await calendlyApi.get("/users/me");
        userUri = meRes.data?.resource?.uri;
        organizationUri = meRes.data?.resource?.current_organization;
      } else {
        throw err;
      }
    }
  }

  // 2. Clean up any previous webhook subscription to avoid duplicate pings
  if (connection.syncMetadata?.webhookSubscriptionId) {
    try {
      const existingId = connection.syncMetadata.webhookSubscriptionId
        .split("/")
        .pop();
      await calendlyApi.delete(`/webhook_subscriptions/${existingId}`);
    } catch (err) {
      console.warn(
        "[Calendly Webhook] Previous subscription cleanup skipped:",
        err.message,
      );
    }
  }

  // 3. Register new webhook subscription with businessId in query
  const webhookUrl = `${process.env.BACKEND_URL}/api/calendlys/webhook?businessId=${businessId}`;

  const subRes = await calendlyApi.post("/webhook_subscriptions", {
    url: webhookUrl,
    events: ["invitee.created", "invitee.canceled"],
    organization: organizationUri,
    user: userUri,
    scope: "user",
  });

  const resource = subRes.data?.resource;

  connection.syncMetadata = {
    ...(connection.syncMetadata || {}),
    organizationUri,
    userUri,
    webhookSubscriptionId: resource?.uri || null,
    webhookSigningKey: resource?.signing_key || null,
  };

  await connection.save();

  console.log(
    `[Calendly Webhook] Subscription established for business: ${businessId} | uri: ${resource?.uri}`,
  );
};

export const setupCalendlyWebhookWatch = catchAsync(async (req, res, next) => {
  const businessId = req.body?.businessId || req.params?.businessId;
  const business = businessId
    ? await Business.findById(businessId)
    : await Business.findOne({ owner: req.user._id });

  if (!business) {
    return next(new AppError("Business profile not found", 404));
  }

  await subscribeCalendlyWebhook(business._id);

  res.status(200).json({
    success: true,
    message: `Calendly webhook notifications enabled for business: ${business._id}`,
  });
});

export const handleCalendlyWebhook = catchAsync(async (req, res) => {
  const { event, payload } = req.body || {};
  const { businessId } = req.query;

  console.log("[Calendly Webhook Hit]", { event, businessId });

  // Acknowledge Calendly immediately so it does not retry
  res.status(200).send("OK");

  if (!event || !payload) {
    console.log("[Calendly Webhook Skip] Missing event or payload");
    return;
  }

  let connection = null;
  if (businessId) {
    connection = await CalendarConnection.findOne({
      business: businessId,
      provider: "calendly",
      status: "active",
    }).select("+accessToken +refreshToken");
  }

  if (!connection) {
    console.warn(
      "[Calendly Webhook Miss] No active CalendarConnection for businessId:",
      businessId,
    );
    return;
  }

  const scheduledEvent = payload.scheduled_event || {};
  const eventUri = scheduledEvent.uri || payload.event;
  const externalEventId = eventUri
    ? eventUri.split("/").pop()
    : payload.uri?.split("/").pop();

  if (!externalEventId) {
    console.warn("[Calendly Webhook] Missing externalEventId in payload");
    return;
  }

  try {
    if (event === "invitee.created") {
      const clientEmail = (payload.email || "").toLowerCase().trim();
      const clientName = (
        payload.name ||
        clientEmail.split("@")[0] ||
        "Client"
      ).trim();
      const appointmentName = (
        scheduledEvent.name || "Calendly Appointment"
      ).trim();
      const startTime = scheduledEvent.start_time;
      const endTime = scheduledEvent.end_time;
      const cancelUrl = payload.cancel_url || "";

      if (!startTime || !endTime || !clientEmail) {
        console.warn("[Calendly Webhook] Incomplete invitee.created payload");
        return;
      }

      const durationMinutes = Math.max(
        1,
        Math.round((new Date(endTime) - new Date(startTime)) / 60000),
      );

      // 1. Check existing Schedule first
      let schedule = await Schedule.findOne({
        business: connection.business,
        provider: "calendly",
        appointmentName,
      });

      let bookingUrl = schedule?.bookingUrl || "";

      // 2. If not yet stored, fetch scheduling_url from Calendly event_type URI
      if (!bookingUrl && scheduledEvent.event_type) {
        try {
          const eventTypeUuid = scheduledEvent.event_type.split("/").pop();
          const accessToken = decryptToken(connection.accessToken);

          const etRes = await axios.get(
            `https://api.calendly.com/event_types/${eventTypeUuid}`,
            {
              headers: {
                Authorization: `Bearer ${accessToken}`,
              },
            },
          );

          bookingUrl = (etRes.data?.resource?.scheduling_url || "").trim();
        } catch (err) {
          console.warn(
            "[Calendly Webhook] Could not fetch event_type scheduling_url:",
            err.response?.data || err.message,
          );
        }
      }

      // 3. Upsert Schedule so future events & dashboard list have full metadata + bookingUrl
      schedule = await Schedule.findOneAndUpdate(
        {
          business: connection.business,
          provider: "calendly",
          appointmentName,
        },
        {
          $set: {
            durationMinutes,
            ...(bookingUrl && { bookingUrl }),
          },
          $setOnInsert: {
            calendarId: connection.syncMetadata?.organizationUri || "calendly",
            bookingUrl: "",
            isActive: true,
          },
        },
        { upsert: true, returnDocument: "after" },
      );

      const resolvedBookingUrl = bookingUrl || schedule?.bookingUrl || "";

      const existing = await Appointment.findOne({
        business: connection.business,
        externalEventId,
      });

      if (!existing) {
        await Appointment.create({
          business: connection.business,
          clientName,
          clientEmail,
          appointmentName,
          startTime: new Date(startTime),
          endTime: new Date(endTime),
          status: "booked",
          source: "calendly",
          externalEventId,
          cancelUrl,
          bookingUrl: resolvedBookingUrl,
        });

        console.log(
          `[Calendly Webhook] Appointment created: ${externalEventId} for business: ${connection.business}`,
        );
      } else if (!existing.bookingUrl && resolvedBookingUrl) {
        existing.bookingUrl = resolvedBookingUrl;
        await existing.save();
      }
    } else if (event === "invitee.canceled") {
      const appointment = await Appointment.findOne({
        business: connection.business,
        externalEventId,
      });

      if (!appointment) {
        console.warn(
          `[Calendly Webhook] No matching appointment found to cancel: ${externalEventId}`,
        );
        return;
      }

      if (appointment.status !== "cancelled") {
        appointment.status = "cancelled";
        await appointment.save();

        console.log(
          `[Calendly Webhook] Appointment cancelled: ${externalEventId}`,
        );

        await handleAppointmentCancellation(
          appointment._id,
          connection.business,
        );
      }
    }

    connection.lastSyncedAt = new Date();
    await connection.save();
  } catch (err) {
    console.error("[Calendly Webhook Sync Error]:", err);
  }
});
