import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import "dotenv/config";

const app = express();
// Render puts the app behind a proxy; this lets the rate limit see each visitor's real IP.
app.set("trust proxy", 1);

const MODEL = process.env.OPENAI_MODEL || "gpt-6-luna";
const ALLOWED_ORIGINS = (
  process.env.ALLOWED_ORIGINS ||
  "https://ervinclay13.github.io,http://localhost:5173,http://127.0.0.1:5173"
)
  .split(",")
  .map((o) => o.trim().toLowerCase());

// Only the resume site may call this server from a browser.
app.use(
  cors({
    origin: (origin, cb) => cb(null, !!origin && ALLOWED_ORIGINS.includes(origin.toLowerCase())),
  })
);
app.use(express.json({ limit: "20kb" }));

// Each visitor gets 20 AI requests every 15 minutes, so nobody can run up the OpenAI bill.
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Allie needs a short break. Please try again in a few minutes." },
});

app.get("/", (_req, res) => res.json({ ok: true }));

const clean = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");

app.post("/generate", limiter, async (req, res) => {
  const origin = (req.get("origin") || "").toLowerCase();
  if (!ALLOWED_ORIGINS.includes(origin)) {
    return res.status(403).json({ error: "Not allowed." });
  }

  const section = clean(req.body.section, 80);
  const jobTitle = clean(req.body.jobTitle, 120);
  const background = clean(req.body.background, 4000);
  const current = clean(req.body.current, 4000);

  if (!section) return res.status(400).json({ error: "Please give the section a title first." });
  if (!jobTitle) return res.status(400).json({ error: "Please enter the job you're applying for first." });

  if (!process.env.OPENAI_API_KEY) {
    console.error("OPENAI_API_KEY is not set");
    return res.status(500).json({ error: "Allie isn't set up right now. Please try again later." });
  }

  const instructions = [
    "You write sections of a resume.",
    "Write only the section's content: no heading, no intro, no notes to the reader, no markdown symbols like ** or #.",
    "Use the candidate's real details. Never invent employers, schools, dates, numbers or certifications.",
    "If a detail is missing, write around it, or leave a short placeholder in square brackets such as [Company name].",
    "For experience, use short lines that start with an action verb, each line starting with '- '.",
    "For a summary, write 2 to 3 sentences. For skills, give a comma-separated list.",
    "Keep it under 120 words.",
  ].join(" ");

  const input = [
    `Section: ${section}`,
    `Job the candidate is applying for: ${jobTitle}`,
    `Candidate's background, in their own words: ${background || "(not given)"}`,
    current
      ? `Their current draft of this section, to rewrite and improve:\n${current}`
      : "There is no draft yet; write it from the background.",
  ].join("\n\n");

  try {
    const response = await fetch(`${process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"}/responses`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        instructions,
        input,
        reasoning: { effort: "none" },
        max_output_tokens: 600,
      }),
    });

    const data = await response.json();
    if (!response.ok) {
      console.error("OpenAI API error:", response.status, JSON.stringify(data.error || data));
      return res.status(502).json({ error: "Allie couldn't write that right now. Please try again." });
    }

    // The text is in the "message" items of the output list.
    const result = (data.output || [])
      .filter((item) => item.type === "message")
      .flatMap((item) => item.content || [])
      .filter((part) => part.type === "output_text")
      .map((part) => part.text)
      .join("")
      .trim();

    if (!result) {
      console.error("OpenAI returned no text:", JSON.stringify(data).slice(0, 500));
      return res.status(502).json({ error: "Allie couldn't write that right now. Please try again." });
    }

    res.json({ result });
  } catch (error) {
    console.error("Request to OpenAI failed:", error.message || error);
    res.status(502).json({ error: "Allie couldn't write that right now. Please try again." });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}, model ${MODEL}`);
});
