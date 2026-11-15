import catchAsync from "../utils/catchAsync.js";
import Appointment from "../models/Appointment.js";
import CalendarConnection from "../models/CalendarConnection.js";
import AppError from "../utils/AppError.js";

export const receiveCustomBookingWebhook = catchAsync(
  async (req, res, next) => {
    const { businessId } = req.params;
    const payload = req.body;

    console.log(req);
    console.log(payload);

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

    // 3. Universal Normalizer (handles nested objects from Square/Zapier or flat custom JSON)
    const data = payload.data?.object?.booking || payload.data || payload;

    const externalEventId =
      data.id ||
      data.event_id ||
      data.booking_id ||
      data.externalEventId ||
      `custom_${Date.now()}`;

    const startTime =
      data.startTime ||
      data.start_time ||
      data.start_at ||
      data.datetime ||
      data.start;

    const parsedStartTime = startTime ? new Date(startTime) : new Date();

    const endTime =
      data.endTime ||
      data.end_time ||
      data.end_at ||
      data.end ||
      new Date(new Date(startTime).getTime() + 60 * 60 * 1000);

    const clientName =
      data.clientName ||
      data.client_name ||
      data.customer_name ||
      `${data.firstName || ""} ${data.lastName || ""}`.trim() ||
      "External Client";

    const clientEmail =
      data.clientEmail ||
      data.client_email ||
      data.email ||
      data.customer_email ||
      "";

    const clientPhone =
      data.clientPhone ||
      data.client_phone ||
      data.phone ||
      data.customer_phone ||
      "";

    const serviceName =
      data.serviceName ||
      data.service_name ||
      data.title ||
      data.summary ||
      "Custom Platform Booking";

    // Detect cancellations from either status field or event type string
    const rawStatus =
      `${data.status || ""} ${payload.event || payload.type || ""}`.toLowerCase();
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
        startTime: parsedStartTime,
        endTime: new Date(endTime),
        serviceName,
        status,
        source: "custom",
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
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
