# Allie Resume Server

The server behind the [Allie AI Resume Builder](https://ervinclay13.github.io/Allie-AI-Resume/). It takes a person's notes from the website, asks OpenAI to write the resume text, and sends it back. The website's code is in [Allie-AI-Resume](https://github.com/ErvinClay13/Allie-AI-Resume).

## Why there's a separate server

A website can't keep a secret: anything in it can be read by visitors. This server holds the OpenAI key instead, and protects it:

- **The key lives in an environment variable**, never in the code
- **Only the resume site's address is accepted**; requests from other websites are refused
- **Each visitor gets 20 AI requests every 15 minutes**
- **Request sizes are capped**, and long text is trimmed
- **Error details stay in the server log**; visitors see a friendly message

## Endpoints

| Request | What it does |
| --- | --- |
| `GET /` | Wakes the server and confirms it's running |
| `POST /generate` | Writes one section, or the bullet points for one job or school |
| `POST /draft` | Writes a whole first draft as structured data |

The AI is told to use only the details the person gave, and never to invent employers, dates, numbers, or awards.

## Built with

Node.js, Express, express-rate-limit, and the OpenAI Responses API. Hosted on Render.

## Run it on your computer

You need Node.js 18 or newer and an OpenAI API key.

```bash
git clone https://github.com/ErvinClay13/allie-resume-backend.git
cd allie-resume-backend
npm install
```

Create a file named `.env` with your key. Git ignores this file, so it won't be uploaded:

```
OPENAI_API_KEY=your-key-here
```

Then start it with `npm start`. It runs at `http://localhost:5000`.

| Optional setting | What it changes |
| --- | --- |
| `PORT` | The port to run on |
| `OPENAI_MODEL` | Which OpenAI model writes the text |
| `ALLOWED_ORIGINS` | Which websites may use the server, separated by commas |

## Author

Built by [Ervin Clay](https://ervinclay13.github.io/my-portfolio/).
