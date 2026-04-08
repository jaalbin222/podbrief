"use client";

import { useState, useRef, useCallback } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

type Mode = "general" | "founder" | "deep_dive" | "quick";
type Step = "idle" | "transcribing" | "summarizing" | "done" | "error";

const MODES: { id: Mode; label: string; description: string }[] = [
  { id: "general", label: "General Summary", description: "Balanced overview" },
  { id: "founder", label: "Founder Interview", description: "Investor lens" },
  { id: "deep_dive", label: "Deep Dive", description: "Industry analysis" },
  { id: "quick", label: "Quick Brief", description: "5 bullets max" },
];

export default function Home() {
  const [mode, setMode] = useState<Mode>("general");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [focus, setFocus] = useState("");
  const [step, setStep] = useState<Step>("idle");
  const [summary, setSummary] = useState("");
  const [error, setError] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const outputRef = useRef<HTMLDivElement>(null);

  const reset = () => {
    setStep("idle");
    setSummary("");
    setError("");
    setUrl("");
    setFile(null);
    setFocus("");
    setIsStreaming(false);
    if (abortRef.current) abortRef.current.abort();
  };

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = e.dataTransfer.files[0];
    if (dropped && /\.(mp3|m4a|wav|ogg|webm)$/i.test(dropped.name)) {
      setFile(dropped);
      setUrl("");
    }
  }, []);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (selected) {
      setFile(selected);
      setUrl("");
    }
  };

  const processAudio = async () => {
    if (!url && !file) return;

    setStep("transcribing");
    setError("");
    setSummary("");

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      // Step 1: Transcribe
      let transcribeRes: Response;

      if (file) {
        const formData = new FormData();
        formData.append("file", file);
        transcribeRes = await fetch("/api/transcribe", {
          method: "POST",
          body: formData,
          signal: controller.signal,
        });
      } else {
        transcribeRes = await fetch("/api/transcribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url }),
          signal: controller.signal,
        });
      }

      if (!transcribeRes.ok) {
        const data = await transcribeRes.json();
        throw new Error(data.error || "Transcription failed");
      }

      const { transcript } = await transcribeRes.json();

      // Step 2: Summarize (streaming)
      setStep("summarizing");
      setIsStreaming(true);

      const summarizeRes = await fetch("/api/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript, mode, focus }),
        signal: controller.signal,
      });

      if (!summarizeRes.ok) {
        throw new Error("Summarization failed");
      }

      const reader = summarizeRes.body?.getReader();
      const decoder = new TextDecoder();

      if (!reader) throw new Error("No response stream");

      let accumulated = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split("\n");

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            const data = line.slice(6);
            if (data === "[DONE]") continue;

            try {
              const parsed = JSON.parse(data);
              if (parsed.error) throw new Error(parsed.error);
              if (parsed.text) {
                accumulated += parsed.text;
                setSummary(accumulated);
              }
            } catch {
              // Skip malformed JSON
            }
          }
        }

        // Auto-scroll
        if (outputRef.current) {
          outputRef.current.scrollTop = outputRef.current.scrollHeight;
        }
      }

      setIsStreaming(false);
      setStep("done");
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setError((err as Error).message || "Something went wrong");
      setStep("error");
      setIsStreaming(false);
    }
  };

  const copyToClipboard = () => {
    navigator.clipboard.writeText(summary);
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
      <header className="border-b border-white/10 px-6 py-4">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-brand flex items-center justify-center text-white font-bold text-sm">
              P
            </div>
            <h1 className="text-lg font-semibold text-text">PodBrief</h1>
          </div>
          {step !== "idle" && (
            <button
              onClick={reset}
              className="text-sm text-text-muted hover:text-text transition-colors"
            >
              New
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center px-6 py-12">
        <div className="w-full max-w-2xl">
          {/* Input View */}
          {step === "idle" && (
            <div className="space-y-8">
              <div className="text-center space-y-2">
                <h2 className="text-3xl font-bold text-text">
                  Drop a podcast, get smart notes
                </h2>
                <p className="text-text-muted">
                  Paste a URL or upload an audio file. Pick a mode. Get a
                  summary.
                </p>
              </div>

              {/* Mode selector */}
              <div className="flex flex-wrap gap-2 justify-center">
                {MODES.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setMode(m.id)}
                    className={`px-4 py-2 rounded-full text-sm font-medium transition-all ${
                      mode === m.id
                        ? "bg-brand text-white shadow-lg shadow-brand/25"
                        : "bg-white/5 text-text-muted hover:bg-white/10 hover:text-text"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {/* URL input */}
              <div className="space-y-3">
                <input
                  type="text"
                  placeholder="Paste podcast URL (YouTube, Spotify, etc.)"
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    if (e.target.value) setFile(null);
                  }}
                  className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-text placeholder:text-text-muted/50 focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand transition-all"
                />

                <div className="flex items-center gap-4">
                  <div className="flex-1 h-px bg-white/10" />
                  <span className="text-xs text-text-muted uppercase tracking-wider">
                    or
                  </span>
                  <div className="flex-1 h-px bg-white/10" />
                </div>

                {/* File drop zone */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  onClick={() =>
                    document.getElementById("file-input")?.click()
                  }
                  className={`drop-zone rounded-xl p-8 text-center cursor-pointer ${
                    isDragging ? "dragging" : ""
                  }`}
                >
                  <input
                    id="file-input"
                    type="file"
                    accept=".mp3,.m4a,.wav,.ogg,.webm"
                    onChange={handleFileSelect}
                    className="hidden"
                  />
                  {file ? (
                    <div className="space-y-1">
                      <p className="text-text font-medium">{file.name}</p>
                      <p className="text-text-muted text-sm">
                        {(file.size / (1024 * 1024)).toFixed(1)} MB
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-text-muted">
                        Drop an audio file here or click to browse
                      </p>
                      <p className="text-text-muted/50 text-xs">
                        MP3, M4A, WAV, OGG, WebM
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Optional focus */}
              <input
                type="text"
                placeholder="Optional: what should we focus on? (e.g., AI trends, fundraising)"
                value={focus}
                onChange={(e) => setFocus(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-text placeholder:text-text-muted/50 focus:outline-none focus:border-brand/50 transition-all text-sm"
              />

              {/* Submit */}
              <button
                onClick={processAudio}
                disabled={!url && !file}
                className="w-full py-3 rounded-xl bg-brand text-white font-semibold text-lg hover:bg-brand-dark transition-colors disabled:opacity-30 disabled:cursor-not-allowed shadow-lg shadow-brand/20"
              >
                Summarize
              </button>
            </div>
          )}

          {/* Processing / Output View */}
          {step !== "idle" && (
            <div className="space-y-6">
              {/* Progress steps */}
              <div className="flex items-center gap-4 justify-center text-sm">
                <StepIndicator
                  label="Transcribing"
                  active={step === "transcribing"}
                  done={
                    step === "summarizing" ||
                    step === "done"
                  }
                />
                <div className="w-8 h-px bg-white/10" />
                <StepIndicator
                  label="Summarizing"
                  active={step === "summarizing"}
                  done={step === "done"}
                />
              </div>

              {/* Error */}
              {step === "error" && (
                <div className="bg-accent/10 border border-accent/30 rounded-xl p-4 text-center">
                  <p className="text-accent font-medium">{error}</p>
                  <button
                    onClick={reset}
                    className="mt-3 text-sm text-text-muted hover:text-text"
                  >
                    Try again
                  </button>
                </div>
              )}

              {/* Summary output */}
              {summary && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-text-muted uppercase tracking-wider">
                      {MODES.find((m) => m.id === mode)?.label}
                    </span>
                    {step === "done" && (
                      <button
                        onClick={copyToClipboard}
                        className="text-xs text-text-muted hover:text-brand-light transition-colors flex items-center gap-1"
                      >
                        <svg
                          className="w-3.5 h-3.5"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={2}
                        >
                          <path d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                        </svg>
                        Copy
                      </button>
                    )}
                  </div>
                  <div
                    ref={outputRef}
                    className="bg-white/[0.03] border border-white/10 rounded-xl p-6 max-h-[60vh] overflow-y-auto"
                  >
                    <div
                      className={`prose-podcast ${
                        isStreaming ? "streaming-cursor" : ""
                      }`}
                    >
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {summary}
                      </ReactMarkdown>
                    </div>
                  </div>
                </div>
              )}

              {/* Cancel button during processing */}
              {(step === "transcribing" || step === "summarizing") && (
                <button
                  onClick={() => {
                    abortRef.current?.abort();
                    reset();
                  }}
                  className="block mx-auto text-sm text-text-muted hover:text-accent transition-colors"
                >
                  Cancel
                </button>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-white/10 px-6 py-4 text-center text-xs text-text-muted">
        Built with Claude &middot; Whisper &middot; Next.js
      </footer>
    </div>
  );
}

function StepIndicator({
  label,
  active,
  done,
}: {
  label: string;
  active: boolean;
  done: boolean;
}) {
  return (
    <div
      className={`flex items-center gap-2 ${active ? "step-active" : ""}`}
    >
      <div
        className={`step-dot w-2 h-2 rounded-full transition-colors ${
          done
            ? "bg-green-400"
            : active
            ? "bg-brand-light"
            : "bg-white/20"
        }`}
      />
      <span
        className={
          done
            ? "text-green-400"
            : active
            ? "text-text"
            : "text-text-muted/50"
        }
      >
        {label}
      </span>
    </div>
  );
}
