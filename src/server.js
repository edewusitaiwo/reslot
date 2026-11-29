import dotenv from "dotenv";
import app from "./app.js";
import connectDB from "./config/db.js";
import { startWaitlistExpirationJob } from "./helpers/waitlist.helper.js";

dotenv.config();

const PORT = process.env.PORT || 9001;

const startServer = async () => {
  await connectDB();
  startWaitlistExpirationJob();

  app.listen(PORT, () => {
    console.log(
      `Server is running in ${process.env.NODE_ENV || "development"} mode on port: ${PORT}`,
    );
  });
};

startServer();
