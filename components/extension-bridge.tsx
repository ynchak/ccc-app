"use client";

import { useEffect } from "react";

import {
  bridgeMessage,
  parseExtensionImport,
  readExtensionMessage,
} from "@/lib/extension-bridge";
import { useExtensionImport } from "@/lib/store/extension-import-store";
import { modeFromPathname } from "@/lib/workspace-mode";

function reply(type: string, payload?: unknown, requestId?: string) {
  window.postMessage(bridgeMessage(type, payload, requestId), window.location.origin);
}

/**
 * Приём сообщений от расширения. Сообщает `ready` при загрузке и в ответ на
 * `ping`; `import-ids` открывает окно загрузки с присланными ID —
 * загрузку подтверждает пользователь.
 */
export function ExtensionBridge() {
  useEffect(() => {
    const handle = (event: MessageEvent) => {
      // Только сообщения из этой же вкладки: их пересылает content script.
      if (event.source !== window || event.origin !== window.location.origin) {
        return;
      }
      const message = readExtensionMessage(event.data);
      if (!message) return;

      if (message.type === "ping") {
        reply("ready", undefined, message.requestId);
        return;
      }

      if (message.type === "import-ids") {
        const parsed = parseExtensionImport(message.payload);
        if (!parsed.ok) {
          reply("import-ids:rejected", { error: parsed.error }, message.requestId);
          return;
        }
        useExtensionImport
          .getState()
          .receive(parsed.value, modeFromPathname(window.location.pathname));
        reply(
          "import-ids:accepted",
          { count: parsed.value.ids.length },
          message.requestId,
        );
      }
    };

    window.addEventListener("message", handle);
    reply("ready");
    return () => window.removeEventListener("message", handle);
  }, []);

  return null;
}
