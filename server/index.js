import express from "express";
import "dotenv/config";

const app = express();
const PORT = process.env.PORT || 5000;
app.use(express.json());

const router = express.Router();

router.get("/hello", (req, res) => {
  res.send("Hi there");
});

router.get("/webhook", (req, res) => {
  const verifyToken = process.env.VERIFY_TOKEN;
  if (
    verifyToken &&
    req.query["hub.mode"] === "subscribe" &&
    req.query["hub.verify_token"] === verifyToken
  ) {
    res.send(req.query["hub.challenge"]);
  } else {
    res.sendStatus(403);
  }
});

router.post("/webhook", (req, res) => {
  console.log(JSON.stringify(req.body, null, 2));
  res.sendStatus(200);
});

router.post("/test", (req, res) => {
  res.status(200).json({ ok: true, message: "Test endpoint working" });
});

// Mount routes at both root and /api so local and Vercel rewrites work identically
app.use("/", router);
app.use("/api", router);

export async function sendMessage(to, text) {
  const payload = {
    messaging_product: "whatsapp",
    to: String(to),
    type: "text",
    text: {
      body: text,
    },
  };
  const response = await fetch(
    `https://graph.facebook.com/v25.0/${process.env.PHONE_NUMBER_ID}/messages`,
    {
      method: "POST",
      headers: {
        "Content-type": "application/json",
        Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
      },
      body: JSON.stringify(payload),
    },
  );

  const result = await response.json();
  if (!response.ok) {
    console.error(`HTTP error! Status: ${response.status}`, result);
  }
  return result;
}

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`listening to PORT http://localhost:${PORT}`);
  });
}

export default app;
