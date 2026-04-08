import Anthropic from "@anthropic-ai/sdk";

const anthropic = new Anthropic();

const SYSTEM_PROMPTS: Record<string, string> = {
  general: `You are an expert podcast summarizer. Given a transcript, produce a well-structured summary with:
- **Overview**: 2-3 sentence synopsis
- **Key Topics**: Bulleted list of main topics discussed
- **Key Takeaways**: The most important insights or conclusions
- **Notable Quotes**: Any memorable or impactful quotes (with speaker if identifiable)
- **Action Items**: Any recommended actions or next steps mentioned

Use markdown formatting. Be concise but thorough.`,

  founder: `You are an analyst summarizing a founder/startup interview for investors. Given a transcript, produce:
- **Company & Founder**: Who is being interviewed, what's the company
- **Traction & Metrics**: Any numbers, growth, revenue, users mentioned
- **Business Model**: How they make or plan to make money
- **Market Opportunity**: TAM/SAM/SOM or market size signals
- **Fundraising**: Any mention of funding, valuation, investors
- **Red Flags**: Anything concerning (vague answers, pivots, founder conflicts)
- **Key Quotes**: Most revealing quotes from the founder

Use markdown formatting. Be direct and analytical.`,

  deep_dive: `You are an industry analyst summarizing a technical deep-dive podcast. Given a transcript, produce:
- **Topic Overview**: What industry/technology is being discussed
- **Key Trends**: Major trends and developments identified
- **Data Points**: Any specific numbers, statistics, or research cited
- **Companies Mentioned**: Companies discussed and in what context
- **Expert Opinions**: Key viewpoints from speakers
- **Implications**: What this means for the industry going forward

Use markdown formatting. Focus on actionable intelligence.`,

  quick: `You are a concise summarizer. Given a podcast transcript, produce a **5-bullet executive summary**. Each bullet should be one impactful sentence capturing the most important points. No headers, no fluff — just the five most important things from this conversation. Use markdown bullet points.`,
};

export async function POST(request: Request) {
  const { transcript, mode = "general", focus } = await request.json();

  if (!transcript || typeof transcript !== "string") {
    return Response.json({ error: "Transcript is required" }, { status: 400 });
  }

  const systemPrompt =
    SYSTEM_PROMPTS[mode] || SYSTEM_PROMPTS.general;
  const focusInstruction = focus
    ? `\n\nThe user wants you to especially focus on: ${focus}`
    : "";

  const stream = anthropic.messages.stream({
    model: "claude-sonnet-4-20250514",
    max_tokens: 4096,
    system: systemPrompt + focusInstruction,
    messages: [
      {
        role: "user",
        content: `Here is the podcast transcript to summarize:\n\n${transcript}`,
      },
    ],
  });

  const encoder = new TextEncoder();

  const readable = new ReadableStream({
    async start(controller) {
      try {
        for await (const event of stream) {
          if (
            event.type === "content_block_delta" &&
            event.delta.type === "text_delta"
          ) {
            const data = JSON.stringify({ text: event.delta.text });
            controller.enqueue(encoder.encode(`data: ${data}\n\n`));
          }
        }
        controller.enqueue(encoder.encode(`data: [DONE]\n\n`));
        controller.close();
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Summarization failed";
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ error: message })}\n\n`)
        );
        controller.close();
      }
    },
  });

  return new Response(readable, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
