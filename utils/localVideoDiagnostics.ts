import { File, Paths } from "expo-file-system";
import { AppState, Platform } from "react-native";

export const localVideoDiagnosticsEnabled =
  Platform.OS === "ios" && process.env.EXPO_PUBLIC_HYDRA_LOCAL_BUILD === "1";

export function recordLocalVideoEvent(
  event: string,
  details: Record<string, number> = {},
) {
  if (!localVideoDiagnosticsEnabled) return;

  try {
    const file = new File(Paths.document, "hydra-video-diagnostics.log");
    if (file.exists && (file.size ?? 0) >= 512 * 1024) {
      const previous = new File(
        Paths.document,
        "hydra-video-diagnostics.previous.log",
      );
      if (previous.exists) previous.delete();
      file.move(previous);
    }
    const current = new File(Paths.document, "hydra-video-diagnostics.log");
    if (!current.exists) current.create();
    const line = JSON.stringify({
      time: new Date().toISOString(),
      event,
      ...details,
    });
    const handle = current.open();
    try {
      handle.offset = handle.size ?? 0;
      handle.writeBytesSync(new TextEncoder().encode(line + "\n"));
    } finally {
      handle.close();
    }
  } catch {
    // Diagnostics must never interrupt playback.
  }
}

if (localVideoDiagnosticsEnabled) {
  recordLocalVideoEvent("session.start");
  AppState.addEventListener("change", (state) =>
    recordLocalVideoEvent(`app.${state}`),
  );
  AppState.addEventListener("memoryWarning", () =>
    recordLocalVideoEvent("memory.warning"),
  );
}
