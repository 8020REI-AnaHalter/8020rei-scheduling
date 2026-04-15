const { google } = require("googleapis");
const { createClient } = require("@supabase/supabase-js");

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE
);

const oauth2Client = new google.auth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  "https://developers.google.com/oauthplayground"
);

oauth2Client.setCredentials({
  refresh_token: process.env.GOOGLE_REFRESH_TOKEN,
});

function stripDashes(str) {
  return str.replace(/\u2013|\u2014|\u2012/g, "-");
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const { first, last, email, dialCode, phone, date, slot } = req.body;

  if (!first || !last || !email || !phone || !date || !slot) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  const fullName = `${first} ${last}`;
  const fullPhone = `${dialCode} ${phone}`;
  const DURATION = 60;
  const ZOOM = "https://us02web.zoom.us/j/9086520750";
  const RECRUITER = "Ana Cristina Halter";
  const RECRUITER_EMAIL = "anacristina@8020rei.com";

  const [h, m] = slot.split(":").map(Number);
  const endH = h + Math.floor((m + DURATION) / 60);
  const endM = (m + DURATION) % 60;
  const endTime = `${String(endH).padStart(2, "0")}:${String(endM).padStart(2, "0")}`;
  const startISO = `${date}T${slot}:00-05:00`;
  const endISO = `${date}T${endTime}:00-05:00`;

  const dateObj = new Date(`${date}T12:00:00-05:00`);
  const DAYS = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
  const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  const dateLabel = `${DAYS[dateObj.getDay()]}, ${MONTHS[dateObj.getMonth()]} ${dateObj.getDate()}, ${dateObj.getFullYear()}`;

  try {
    // 1. Save to Supabase
    const { error: dbError } = await supabase.from("bookings").insert({
      first_name: first,
      last_name: last,
      email,
      phone: fullPhone,
      date,
      slot,
      created_at: new Date().toISOString(),
    });
    if (dbError) console.error("Supabase error:", dbError);

    // 2. Create Google Calendar event
    const calendar = google.calendar({ version: "v3", auth: oauth2Client });
    await calendar.events.insert({
      calendarId: "primary",
      sendUpdates: "all",
      resource: {
        summary: `Interview: ${fullName}`,
        description: `Initial interview with ${fullName}\nEmail: ${email}\nPhone: ${fullPhone}\nZoom: ${ZOOM}`,
        location: ZOOM,
        start: { dateTime: startISO, timeZone: "America/Bogota" },
        end: { dateTime: endISO, timeZone: "America/Bogota" },
        attendees: [
          { email: RECRUITER_EMAIL, organizer: true },
          { email },
        ],
      },
    });

    // 3. Send confirmation email via Gmail
    const gmail = google.gmail({ version: "v1", auth: oauth2Client });
    const emailBody = stripDashes(`Hi ${first},

We are excited to confirm your interview with 8020REI (https://8020rei.com/). Here are your details:

Date: ${dateLabel}
Time: ${slot} Colombia Time (COT)
Duration: 60 minutes
Interviewer: ${RECRUITER}
Platform: Zoom
Link: ${ZOOM}

Please join 5 minutes early to test your audio and video.

If you need to reschedule or have any questions, simply reply to this email.

We look forward to meeting you!

Warm regards,
${RECRUITER}
Talent Acquisition | 8020REI (https://8020rei.com/)
${RECRUITER_EMAIL}`);

    const subject = `Interview Confirmed - 8020REI | ${dateLabel} at ${slot}`;
    const rawMessage = [
      `From: ${RECRUITER} <${RECRUITER_EMAIL}>`,
      `To: ${email}`,
      `Subject: ${subject}`,
      `Content-Type: text/plain; charset=utf-8`,
      ``,
      emailBody,
    ].join("\n");

    const encodedMessage = Buffer.from(rawMessage)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

    await gmail.users.messages.send({
      userId: "me",
      resource: { raw: encodedMessage },
    });

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error("Booking error:", err);
    return res.status(500).json({ error: "Booking failed", detail: err.message });
  }
};
