import catchAsync from "../utils/catchAsync.js";
import Appointment from "../models/Appointment.js";
import CalendarConnection from "../models/CalendarConnection.js";
import AppError from "../utils/AppError.js";

export const receiveCustomBookingWebhook = catchAsync(
  async (req, res, next) => {
    const { businessId } = req.params;
    const payload = req.body;

    // 1. Verify the business has an active "custom" connection
    const connection = await CalendarConnection.findOne({
      business: businessId,
      provider: "custom",
      status: "active",
    });

    if (!connection) {
      return next(
        new AppError(
          "No active custom platform connection found for this business",
          404,
        ),
      );
    }

    // 2. Optional Security Check: If the sender includes a secret header, verify it
    const incomingSecret = req.headers["x-webhook-secret"];
    const storedSecret = connection.syncMetadata?.webhookSecret;
    if (incomingSecret && storedSecret && incomingSecret !== storedSecret) {
      return next(new AppError("Invalid webhook secret", 401));
    }

    // 3. Universal Normalizer (handles nested objects from Cal.com/Square/Zapier or flat custom JSON)
    let data =
      payload.payload ||
      payload.data?.object?.booking ||
      payload.data ||
      payload;

    const externalEventId =
      data.uid ||
      data.id ||
      data.event_id ||
      data.booking_id ||
      data.externalEventId ||
      `custom_${Date.now()}`;

    // 3b. Acuity ID-Only Ping Hydration: If Acuity only sent an ID without schedule details, fetch full appointment
    const hasStartTime = Boolean(
      data.startTime ||
      data.start_time ||
      data.start_at ||
      data.datetime ||
      data.start,
    );

    if (
      !hasStartTime &&
      (data.appointmentTypeID || data.calendarID) &&
      connection.syncMetadata?.userId &&
      connection.syncMetadata?.apiKey
    ) {
      try {
        const authHeader = Buffer.from(
          `${connection.syncMetadata.userId}:${connection.syncMetadata.apiKey}`,
        ).toString("base64");

        const acuityRes = await fetch(
          `https://acuityscheduling.com/api/v1/appointments/${externalEventId}`,
          {
            headers: {
              Authorization: `Basic ${authHeader}`,
            },
          },
        );

        if (acuityRes.ok) {
          const fullAcuityBooking = await acuityRes.json();
          data = { ...data, ...fullAcuityBooking };
        }
      } catch (err) {
        console.error("Failed to fetch full appointment from Acuity API:", err);
      }
    }

    const startTime =
      data.startTime ||
      data.start_time ||
      data.start_at ||
      data.datetime ||
      data.start;

    if (!startTime) {
      return next(
        new AppError(
          "Missing booking start time in webhook payload (and unable to fetch full details)",
          400,
        ),
      );
    }

    const endTime =
      data.endTime ||
      data.end_time ||
      data.end_at ||
      data.end ||
      new Date(new Date(startTime).getTime() + 60 * 60 * 1000);

    const clientName =
      data.attendees?.[0]?.name ||
      data.clientName ||
      data.client_name ||
      data.customer_name ||
      `${data.firstName || ""} ${data.lastName || ""}`.trim() ||
      "External Client";

    const clientEmail =
      data.attendees?.[0]?.email ||
      data.clientEmail ||
      data.client_email ||
      data.email ||
      data.customer_email ||
      "";

    const clientPhone =
      data.attendees?.[0]?.phone ||
      data.clientPhone ||
      data.client_phone ||
      data.phone ||
      data.customer_phone ||
      "";

    const serviceName =
      data.type ||
      data.serviceName ||
      data.service_name ||
      data.title ||
      data.summary ||
      "Custom Platform Booking";

    // Detect cancellations from either status field or event/action string
    const rawStatus =
      `${data.status || ""} ${data.canceled ? "cancelled" : ""} ${payload.event || payload.triggerEvent || payload.type || payload.action || ""}`.toLowerCase();
    const status = rawStatus.includes("cancel") ? "cancelled" : "booked";

    // 4. Upsert the appointment (prevents duplicate bookings on webhook retries)
    const appointment = await Appointment.findOneAndUpdate(
      { business: businessId, externalEventId },
      {
        business: businessId,
        externalEventId,
        clientName,
        clientEmail,
        clientPhone,
        startTime: new Date(startTime),
        endTime: new Date(endTime),
        serviceName,
        status,
        source: "custom",
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    // 5. Update lastSyncedAt timestamp
    connection.lastSyncedAt = new Date();
    await connection.save();

    res.status(200).json({
      success: true,
      message: "Custom booking webhook synced successfully",
      data: {
        appointmentId: appointment._id,
        externalEventId: appointment.externalEventId,
        status: appointment.status,
      },
    });
  },
);
