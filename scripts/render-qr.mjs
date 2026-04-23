import fs from "node:fs";
import path from "node:path";

import QRCode from "qrcode";
import qrcodeTerminal from "qrcode-terminal";

export async function generateQrArtifacts(content, outputDir) {
  fs.mkdirSync(outputDir, { recursive: true });

  const pngPath = path.join(outputDir, "qr-login.png");
  const textPath = path.join(outputDir, "qr-login.txt");

  const terminalQr = await new Promise((resolve) => {
    qrcodeTerminal.generate(content, { small: false }, (qr) => {
      resolve(qr);
    });
  });

  await QRCode.toFile(pngPath, content, {
    margin: 2,
    width: 512,
  });

  fs.writeFileSync(textPath, content, "utf-8");

  return {
    pngPath,
    textPath,
    terminalQr,
  };
}
