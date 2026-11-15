import dotenv from "dotenv";
import { google } from "googleapis";

dotenv.config();

export const createGoogleOAuthClient = () => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;

  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error(
      "Google OAuth credentials (CLIENT_ID, CLIENT_SECRET, GOOGLE_REDIRECT_URI) are missing from environment variable.",
    );
  }

  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
};

export const GOOGLE_CALENDAR_SCOPES = [
  "https://www.googleapis.com/auth/calendar",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
];
