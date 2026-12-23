import { Groq } from "groq-sdk";
import "dotenv/config";

const groq = new Groq();

export async function getAiReply(text) {
  const chatCompletion = await groq.chat.completions.create({
    messages: [
      {
        role: "user",
        content: text,
      },
    ],
    model: "qwen/qwen3.8-27b",
    temperature: 0.6,
    max_completion_tokens: 2048,
    top_p: 0.95,
    stream: false,
    reasoning_effort: "default",
    stop: null,
  });
  return chatCompletion?.choices?.[0]?.message?.content;
  //   for await (const chunk of chatCompletion) {
  //     console.log(process.stdout.write(chunk.choices[0]?.delta?.content || ""));
  //   }
}
