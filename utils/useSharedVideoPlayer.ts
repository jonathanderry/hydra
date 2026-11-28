import { createVideoPlayer, VideoPlayer } from "expo-video";
import { useEffect, useId } from "react";
import VideoCache from "./VideoCache";
import { onVolumeButtonPressed } from "../modules/volume-button-detector";
import KeyStore from "./KeyStore";
import { AppState } from "react-native";
import {
  localVideoDiagnosticsEnabled,
  recordLocalVideoEvent,
} from "./localVideoDiagnostics";

type Entry = {
  player: VideoPlayer;
  owners: Set<string>;
  diagnosticId: number;
};

const entries = new Map<string, Entry>();
let nextDiagnosticId = 0;

const backgroundPositions = new Map<string, number>();

function releaseEntry(source: string, entry: Entry, ownerId: string) {
  if (!entry.owners.delete(ownerId) || entry.owners.size > 0) return;
  setTimeout(() => {
    // A later release may have already destroyed this entry or replaced it in the map.
    if (entry.owners.size > 0 || entries.get(source) !== entry) return;
    entries.delete(source);
    recordLocalVideoEvent("player.release.start", {
      id: entry.diagnosticId,
      active: entries.size,
    });
    const position = entry.player.currentTime;
    if (Number.isFinite(position) && position > 0) {
      backgroundPositions.set(source, position);
    }
    entry.player.release();
    recordLocalVideoEvent("player.release.finished", {
      id: entry.diagnosticId,
      active: entries.size,
    });
  }, 250);
}

function getEntry(source: string, ownerId: string): Entry {
  const existing = entries.get(source);
  if (existing) {
    existing.owners.add(ownerId);
    return existing;
  }
  const diagnosticId = localVideoDiagnosticsEnabled ? ++nextDiagnosticId : 0;
  recordLocalVideoEvent("player.create.start", {
    id: diagnosticId,
    active: entries.size,
  });
  const player = createVideoPlayer(VideoCache.makeCachedVideoSource(source));
  player.audioMixingMode = "mixWithOthers";
  player.muted = true;
  player.loop = true;
  player.timeUpdateEventInterval = 1 / 15;
  player.seekTolerance = {
    toleranceBefore: 0.1,
    toleranceAfter: 0.1,
  };
  player.bufferOptions = {
    maxBufferBytes: 1024 * 1024 * 5, // 5MB - Android only setting (prevents crashes)
  };
  const position = backgroundPositions.get(source) ?? 0;
  if (position > 0) {
    backgroundPositions.delete(source);
    player.currentTime = position;
  }
  const entry: Entry = { player, owners: new Set([ownerId]), diagnosticId };
  entries.set(source, entry);
  recordLocalVideoEvent("player.create.finished", {
    id: diagnosticId,
    active: entries.size,
  });
  return entry;
}

/**
 * True while more than one component holds the same player, i.e. the
 * fullscreen viewer took over a player the post's inline video owns.
 */
export function isPlayerShared(source: string): boolean {
  return (entries.get(source)?.owners.size ?? 0) > 1;
}

let hasUnmutedThisSession = false;

AppState.addEventListener("change", (state) => {
  if (state === "background") {
    hasUnmutedThisSession = false;
  }
});

export function useSharedVideoPlayer(
  source: string,
  canPlayAudio?: boolean,
): VideoPlayer;
export function useSharedVideoPlayer(
  source: string | null,
  canPlayAudio?: boolean,
): VideoPlayer | null;
export function useSharedVideoPlayer(
  source: string | null,
  canPlayAudio: boolean = false,
): VideoPlayer | null {
  const ownerId = useId();
  const entry = source ? getEntry(source, ownerId) : null;

  useEffect(() => {
    if (!entry || !source) return;
    /**
     * This line is no-op normally, but fixes a leak during development fast refresh.
     * When React fast refreshes, it reruns useEffects. Which means we release and
     * might not reacquire the player.
     */
    entry.owners.add(ownerId);
    return () => releaseEntry(source, entry, ownerId);
  }, [source]);

  useEffect(() => {
    if (!entry || !canPlayAudio) return;
    const muteVideosByDefault =
      KeyStore.getBoolean("muteVideosByDefault") ?? true;
    if (!muteVideosByDefault || hasUnmutedThisSession) {
      entry.player.muted = false;
    }
    return () => {
      entry.player.muted = true;
    };
  }, [source]);

  useEffect(() => {
    if (!entry || !canPlayAudio) return;
    let unsubscribeVolPress: (() => void) | undefined = undefined;
    const startVolPress = () => {
      unsubscribeVolPress?.();
      if (!entry.player.muted) return;
      unsubscribeVolPress = onVolumeButtonPressed(() => {
        entry.player.muted = false;
      });
    };
    startVolPress();
    const { remove: unsubscribeMuted } = entry.player.addListener(
      "mutedChange",
      ({ muted }) => {
        startVolPress();
        if (!muted) {
          hasUnmutedThisSession = true;
        }
      },
    );
    return () => {
      unsubscribeMuted();
      unsubscribeVolPress?.();
    };
  }, [source]);

  return entry?.player ?? null;
}
