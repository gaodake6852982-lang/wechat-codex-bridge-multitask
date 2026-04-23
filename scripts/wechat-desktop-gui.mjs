import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const helperScriptPath = path.join(__dirname, "wechat-desktop-gui.py");

function runHelper(args, { timeoutMs = 30_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn("python", [helperScriptPath, ...args], {
      cwd: path.resolve(__dirname, ".."),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        PYTHONIOENCODING: "utf-8",
      },
    });

    let stdout = "";
    let stderr = "";
    let finished = false;
    const timer = setTimeout(() => {
      if (finished) {
        return;
      }
      finished = true;
      child.kill();
      reject(new Error(`desktop wechat helper timeout after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf-8");
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf-8");
    });
    child.on("error", (error) => {
      if (finished) {
        return;
      }
      finished = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      if (finished) {
        return;
      }
      finished = true;
      clearTimeout(timer);
      const output = stdout.trim();
      let parsed = null;
      if (output) {
        const lastJsonStart = output.lastIndexOf("\n{");
        const jsonText = lastJsonStart >= 0 ? output.slice(lastJsonStart + 1) : output;
        try {
          parsed = JSON.parse(jsonText);
        } catch (error) {
          reject(
            new Error(
              `desktop wechat helper returned non-json output (code ${code}): ${output || stderr}`,
            ),
          );
          return;
        }
      }

      if (code !== 0 || parsed?.ok === false) {
        reject(
          new Error(
            parsed?.error ||
              stderr.trim() ||
              `desktop wechat helper failed with exit code ${code ?? "unknown"}`,
          ),
        );
        return;
      }
      resolve(parsed ?? { ok: true });
    });
  });
}

export function inspectDesktopWechat(options = {}) {
  return runHelper(["inspect"], options);
}

export function focusDesktopWechat({ chatName = "", dryRun = false, timeoutMs } = {}) {
  const args = ["focus"];
  if (chatName) {
    args.push("--chat", chatName);
  }
  if (dryRun) {
    args.push("--dry-run");
  }
  return runHelper(args, { timeoutMs });
}

export function sendTextViaDesktopWechat({
  text,
  chatName = "",
  dryRun = false,
  timeoutMs = 30_000,
} = {}) {
  if (!String(text || "").trim()) {
    throw new Error("sendTextViaDesktopWechat requires non-empty text");
  }
  const args = ["send-text", "--text", String(text)];
  if (chatName) {
    args.push("--chat", chatName);
  }
  if (dryRun) {
    args.push("--dry-run");
  }
  return runHelper(args, { timeoutMs });
}

export function sendFilesViaDesktopWechat({
  filePaths,
  chatName = "",
  dryRun = false,
  timeoutMs = 45_000,
} = {}) {
  const paths = Array.isArray(filePaths) ? filePaths.filter(Boolean) : [];
  if (paths.length === 0) {
    throw new Error("sendFilesViaDesktopWechat requires at least one file path");
  }
  const args = ["send-file"];
  if (chatName) {
    args.push("--chat", chatName);
  }
  for (const filePath of paths) {
    args.push("--path", filePath);
  }
  if (dryRun) {
    args.push("--dry-run");
  }
  return runHelper(args, { timeoutMs });
}
