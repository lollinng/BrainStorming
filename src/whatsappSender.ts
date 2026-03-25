import { spawn } from "child_process";

function cleanEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return env;
}

export async function sendWhatsApp(params: {
  to: string;
  message: string;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("claude", [
      "-p",
      "--output-format", "text",
      "--allowedTools", "mcp__whatsapp__send_message",
    ], {
      env: cleanEnv(),
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => { stdout += d.toString(); });
    child.stderr.on("data", (d: Buffer) => { stderr += d.toString(); });

    child.on("error", (err) => reject(new Error(`spawn failed: ${err.message}`)));
    child.on("close", (code) => {
      if (code !== 0 && !stdout) {
        reject(new Error(`claude exited ${code}: ${stderr || "(no stderr)"}`));
      } else {
        resolve();
      }
    });

    const prompt = `Send this exact message via WhatsApp to ${params.to}.
Do not modify the message content. Send it as-is:

${params.message}`;

    child.stdin.write(prompt);
    child.stdin.end();

    setTimeout(() => {
      child.kill();
      reject(new Error("WhatsApp send timed out after 2 minutes"));
    }, 120_000);
  });
}
