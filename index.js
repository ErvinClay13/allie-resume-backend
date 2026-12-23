import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import "dotenv/config";

const app = express();
// Render puts the app behind a proxy; this lets the rate limit see each visitor's real IP.
app.set("trust proxy", 1);

const MODEL = process.env.OPENAI_MODEL || "gpt-6-luna";
const OPENAI_URL = `${process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"}/responses`;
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
app.use(express.json({ limit: "40kb" }));

// Each visitor gets 20 AI requests every 15 minutes, so nobody can run up the OpenAI bill.
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Allie needs a short break. Please try again in a few minutes." },
});

// The site calls this when it opens, so a sleeping server is awake by the time someone asks Allie.
app.get("/", (_req, res) => res.json({ ok: true }));

const clean = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const TRY_AGAIN = "Allie couldn't write that right now. Please try again.";

const RULES = [
  "You write resumes.",
  "Use only the candidate's real details. Never invent employers, schools, job titles, dates, numbers or certifications.",
  "If a detail is missing, leave it out, or use a short placeholder in square brackets such as [Company name].",
  "Plain text only: no markdown symbols like ** or #.",
  "If a job posting is given, match its wording and keywords where they truthfully fit the candidate, so resume-screening software finds them.",
  "Bullet points: start with a strong action verb, past tense for past jobs and present tense for a current job, no period at the end.",
  "Turn each fact the candidate gives into a full, specific bullet, and round them out with the standard duties of that role, described in general terms. Never add numbers, results or awards the candidate didn't give.",
].join(" ");

function checkOrigin(req, res) {
  const origin = (req.get("origin") || "").toLowerCase();
  if (!ALLOWED_ORIGINS.includes(origin)) {
    res.status(403).json({ error: "Not allowed." });
    return false;
  }
  if (!process.env.OPENAI_API_KEY) {
    console.error("OPENAI_API_KEY is not set");
    res.status(500).json({ error: "Allie isn't set up right now. Please try again later." });
    return false;
  }
  return true;
}

function details(body) {
  return {
    jobTitle: clean(body.jobTitle, 120),
    background: clean(body.background, 4000),
    jobPosting: clean(body.jobPosting, 6000),
  };
}

function contextLines({ jobTitle, background, jobPosting }) {
  return [
    `Job the candidate is applying for: ${jobTitle}`,
    `Candidate's background, in their own words: ${background || "(not given)"}`,
    jobPosting ? `The job posting:\n${jobPosting}` : "No job posting was given.",
  ];
}

// Calls OpenAI's Responses API and returns the text of its answer.
async function askOpenAI({ instructions, input, maxTokens, format }) {
  const response = await fetch(OPENAI_URL, {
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
      max_output_tokens: maxTokens,
      ...(format ? { text: { format } } : {}),
    }),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(`OpenAI ${response.status}: ${JSON.stringify(data.error || data)}`);
  }

  // The text is in the "message" items of the output list.
  const text = (data.output || [])
    .filter((item) => item.type === "message")
    .flatMap((item) => item.content || [])
    .filter((part) => part.type === "output_text")
    .map((part) => part.text)
    .join("")
    .trim();
  if (!text) throw new Error(`OpenAI returned no text: ${JSON.stringify(data).slice(0, 500)}`);
  return text;
}

// One section (Summary, Skills or a custom one), or the bullet points for one job or school.
app.post("/generate", limiter, async (req, res) => {
  if (!checkOrigin(req, res)) return;

  const info = details(req.body);
  const mode = req.body.mode === "bullets" ? "bullets" : "section";
  const section = clean(req.body.section, 80);
  const current = clean(req.body.current, 4000);
  const entry = req.body.entry || {};
  const entryTitle = clean(entry.title, 120);
  const entryOrg = clean(entry.org, 120);
  const entryDates = clean(entry.dates, 60);

  if (!info.jobTitle) return res.status(400).json({ error: "Enter the job you're applying for first." });
  if (mode === "section" && !section) return res.status(400).json({ error: "Give this section a title first." });
  if (mode === "bullets" && !entryTitle && !entryOrg)
    return res.status(400).json({ error: "Fill in the title or the place first." });

  const instructions =
    mode === "bullets"
      ? `${RULES} Write 3 to 5 resume bullet points for one entry. Each line starts with '- ' and an action verb. No heading, no intro. Under 90 words.`
      : `${RULES} Write only the content of one resume section: no heading, no intro, no notes to the reader. For a summary, write 2 to 3 sentences. For skills, give a comma-separated list. For anything else, use short lines starting with '- '. Under 120 words.`;

  const input = [
    mode === "bullets"
      ? `Entry: ${[entryTitle, entryOrg, entryDates].filter(Boolean).join(", ")}`
      : `Section: ${section}`,
    ...contextLines(info),
    current
      ? `Their current draft, to rewrite and improve:\n${current}`
      : "There is no draft yet; write it from the background.",
  ].join("\n\n");

  try {
    const result = await askOpenAI({ instructions, input, maxTokens: 600 });
    res.json({ result });
  } catch (error) {
    console.error(error.message || error);
    res.status(502).json({ error: TRY_AGAIN });
  }
});

const entrySchema = {
  type: "object",
  properties: {
    title: { type: "string" },
    org: { type: "string" },
    location: { type: "string" },
    start: { type: "string" },
    end: { type: "string" },
    bullets: { type: "array", items: { type: "string" } },
  },
  required: ["title", "org", "location", "start", "end", "bullets"],
  additionalProperties: false,
};

const resumeFormat = {
  type: "json_schema",
  name: "resume",
  strict: true,
  schema: {
    type: "object",
    properties: {
      summary: { type: "string" },
      skills: { type: "string" },
      experience: { type: "array", items: entrySchema },
      education: { type: "array", items: entrySchema },
    },
    required: ["summary", "skills", "experience", "education"],
    additionalProperties: false,
  },
};

// A whole first draft from the person's notes.
app.post("/draft", limiter, async (req, res) => {
  if (!checkOrigin(req, res)) return;

  const info = details(req.body);
  if (!info.jobTitle) return res.status(400).json({ error: "Enter the job you're applying for first." });
  if (info.background.length < 15)
    return res.status(400).json({ error: "Tell Allie a little about yourself in the About you box first." });

  const instructions = [
    RULES,
    "Write a complete first draft of the candidate's resume.",
    "summary: 2 to 3 sentences.",
    "skills: a comma-separated list.",
    "experience: one item per job in the background, newest first. title is the job title, org the employer.",
    "education: one item per school or training. title is the degree or program, org the school.",
    "start and end are dates exactly as the candidate gave them (end can be 'Present'); use an empty string when not given. Same for location.",
    "bullets: 3 to 5 for each job, starting with an action verb, without a leading dash; 0 to 2 for each school.",
    "Leave experience or education as an empty list if the background mentions none.",
  ].join(" ");

  try {
    const text = await askOpenAI({
      instructions,
      input: contextLines(info).join("\n\n"),
      maxTokens: 2500,
      format: resumeFormat,
    });
    res.json({ resume: JSON.parse(text) });
  } catch (error) {
    console.error(error.message || error);
    res.status(502).json({ error: TRY_AGAIN });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}, model ${MODEL}`);
});
