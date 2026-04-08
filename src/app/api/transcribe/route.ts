import { exec } from "child_process";
import { promisify } from "util";
import { writeFile, unlink, readFile, mkdir } from "fs/promises";
import { join } from "path";
import { tmpdir } from "os";
import { randomUUID } from "crypto";

const execAsync = promisify(exec);

async function downloadAudio(url: string): Promise<string> {
  const outPath = join(tmpdir(), `podbrief-${randomUUID()}.mp3`);

  // Use yt-dlp to download audio
  const { stderr } = await execAsync(
    `yt-dlp -x --audio-format mp3 --audio-quality 4 -o "${outPath}" "${url}"`,
    { timeout: 300_000 }
  );

  if (stderr && stderr.includes("ERROR")) {
    throw new Error(`Download failed: ${stderr}`);
  }

  return outPath;
}

async function transcribeWithWhisper(audioPath: string): Promise<string> {
  const outDir = join(tmpdir(), `podbrief-whisper-${randomUUID()}`);
  await mkdir(outDir, { recursive: true });

  // Use whisper CLI
  await execAsync(
    `whisper "${audioPath}" --model small --output_format txt --output_dir "${outDir}" --language en`,
    { timeout: 600_000 }
  );

  // Read the output text file
  const { stdout: files } = await execAsync(`ls "${outDir}"/*.txt`);
  const txtFile = files.trim().split("\n")[0];
  const transcript = await readFile(txtFile, "utf-8");

  // Cleanup
  await execAsync(`rm -rf "${outDir}"`).catch(() => {});

  return transcript.trim();
}

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") || "";
  let audioPath: string | null = null;
  let shouldCleanup = false;

  try {
    if (contentType.includes("application/json")) {
      // URL-based input
      const { url } = await request.json();
      if (!url) {
        return Response.json({ error: "URL is required" }, { status: 400 });
      }

      audioPath = await downloadAudio(url);
      shouldCleanup = true;
    } else if (contentType.includes("multipart/form-data")) {
      // File upload
      const formData = await request.formData();
      const file = formData.get("file") as File | null;

      if (!file) {
        return Response.json(
          { error: "Audio file is required" },
          { status: 400 }
        );
      }

      const bytes = await file.arrayBuffer();
      const ext = file.name.split(".").pop() || "mp3";
      audioPath = join(tmpdir(), `podbrief-upload-${randomUUID()}.${ext}`);
      await writeFile(audioPath, Buffer.from(bytes));
      shouldCleanup = true;
    } else {
      return Response.json(
        { error: "Invalid content type" },
        { status: 400 }
      );
    }

    const transcript = await transcribeWithWhisper(audioPath);

    return Response.json({ transcript });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Transcription failed";
    return Response.json({ error: message }, { status: 500 });
  } finally {
    if (shouldCleanup && audioPath) {
      await unlink(audioPath).catch(() => {});
    }
  }
}
