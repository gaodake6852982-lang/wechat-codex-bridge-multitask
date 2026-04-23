import fs from "node:fs";
import path from "node:path";

export function createBridgeLogger(logFilePath) {
  fs.mkdirSync(path.dirname(logFilePath), { recursive: true });

  return (message) => {
    const line = `[${new Date().toISOString()}] ${message}`;
    console.log(line);
    fs.appendFileSync(logFilePath, `${line}\n`, "utf-8");
  };
}
