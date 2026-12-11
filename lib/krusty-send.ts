"use client";

import {
  bridgeMessage,
  parseKrustyResult,
  readExtensionMessage,
  type KrustyFile,
  type KrustyResult,
  type SendToKrustyPayload,
} from "@/lib/extension-bridge";

/** Content script расширения подтверждает приём сразу. */
const ACK_TIMEOUT_MS = 3000;
/** Расширению может понадобиться открыть Krusty и дождаться входа. */
const RESULT_TIMEOUT_MS = 180_000;

const NO_EXTENSION =
  "Розширення Akin Bridge не відповідає. Перевірте, що воно встановлене й увімкнене, і оновіть цю вкладку.";

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function toKrustyFiles(
  files: { fileName: string; blob: Blob }[],
): Promise<KrustyFile[]> {
  return Promise.all(
    files.map(async ({ fileName, blob }) => ({
      name: fileName,
      base64: await blobToBase64(blob),
    })),
  );
}

/**
 * Просит расширение открыть Krusty и заполнить форму: флоу, номер заявки,
 * файл. «Добавить задание» пользователь нажимает сам.
 */
export function sendToKrusty(
  payload: SendToKrustyPayload,
): Promise<KrustyResult> {
  const requestId = crypto.randomUUID();

  return new Promise((resolve) => {
    let timer = window.setTimeout(
      () => finish({ ok: false, error: NO_EXTENSION }),
      ACK_TIMEOUT_MS,
    );

    function finish(result: KrustyResult) {
      window.clearTimeout(timer);
      window.removeEventListener("message", handle);
      resolve(result);
    }

    function handle(event: MessageEvent) {
      if (event.source !== window || event.origin !== window.location.origin) {
        return;
      }
      const message = readExtensionMessage(event.data);
      if (!message || message.requestId !== requestId) return;

      if (message.type === "send-to-krusty:received") {
        window.clearTimeout(timer);
        timer = window.setTimeout(
          () =>
            finish({
              ok: false,
              error: "Krusty не відповів. Перевірте вкладку Krusty.",
            }),
          RESULT_TIMEOUT_MS,
        );
        return;
      }
      if (message.type === "send-to-krusty:result") {
        finish(parseKrustyResult(message.payload));
      }
    }

    window.addEventListener("message", handle);
    window.postMessage(
      bridgeMessage("send-to-krusty", payload, requestId),
      window.location.origin,
    );
  });
}
