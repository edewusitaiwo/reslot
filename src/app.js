import express from "express";
import cors from "cors";
import morgan from "morgan";

import globalErrorHandler from "./middleware/errorMidleware.js";

import authRoutes from "./routes/auth.routes.js";
import userRoutes from "./routes/user.routes.js";
import businessRoutes from "./routes/business.routes.js";
import clientRoutes from "./routes/client.routes.js";
import waitlistRoutes from "./routes/waitlist.routes.js";
import appointmentRoutes from "./routes/appointment.routes.js";
import calendarRoutes from "./routes/calendar.routes.js";
import calendlyRoutes from "./routes/calendly.routes.js";
import scheduleRoutes from "./routes/schedule.routes.js";
import cronRoutes from "./routes/cron.routes.js";

const app = express();

app.use(cors());
app.use(morgan("dev"));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/businesses", businessRoutes);
app.use("/api/clients", clientRoutes);
app.use("/api/waitlists", waitlistRoutes);
app.use("/api/appointments", appointmentRoutes);
app.use("/api/calendars", calendarRoutes);
app.use("/api/calendlys", calendlyRoutes);
app.use("/api/schedules", scheduleRoutes);
app.use("/api/cron", cronRoutes);

app.use((req, res, next) => {
  res.status(404).json({
    status: "error",
    message: `Route not found: ${req.originalUrl}`,
  });
});

app.use(globalErrorHandler);

export default app;
