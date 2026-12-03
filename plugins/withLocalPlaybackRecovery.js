const fs = require("node:fs");
const path = require("node:path");
const { withDangerousMod } = require("expo/config-plugins");

function replaceOnce(source, before, after, file) {
  if (source.includes(after)) return source;
  if (!source.includes(before))
    throw new Error(`Playback patch no longer matches ${file}`);
  return source.replace(before, after);
}

const diagnostics = String.raw`
private enum HydraLocalPlayerLifetime {
  private static let players = NSHashTable<AVPlayer>.weakObjects()
  private static var created = 0
  private static var released = 0
  private static var snapshotPending = false

  static func createdPlayer(_ player: AVPlayer) {
    runOnMainThread { [weak player] in
      created += 1
      if let player { players.add(player) }
      scheduleSnapshot()
    }
  }

  static func releasedPlayer() {
    runOnMainThread {
      released += 1
      scheduleSnapshot()
    }
  }

  private static func scheduleSnapshot() {
    guard !snapshotPending else { return }
    snapshotPending = true
    DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
      snapshotPending = false
      guard let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else { return }
      let time = ISO8601DateFormatter().string(from: Date())
      let line = "\(time) created=\(created) tornDown=\(released) nativeAlive=\(players.allObjects.count)\n"
      let url = documents.appendingPathComponent("hydra-native-player-lifetime.log")
      try? line.write(to: url, atomically: true, encoding: .utf8)
    }
  }
}
`;

function applyLocalPlaybackRecovery(projectRoot) {
  function patch(relative, edits, append = "") {
    const file = path.join(projectRoot, relative);
    const original = fs.readFileSync(file, "utf8");
    let updated = original;
    for (const [before, after] of edits) {
      updated = replaceOnce(updated, before, after, relative);
    }
    if (append && !updated.includes(append)) updated += append;
    if (updated !== original) fs.writeFileSync(file, updated);
  }

  // Expo Video's wrapper knows which AVPlayer was released. Detach it from
  // AVKit on the main queue even when the React view remains recycled.
  patch(
    "node_modules/expo-video/ios/OrientationAVPlayerViewControllerWrapper.swift",
    [
      [
        "    oldController.view.removeFromSuperview()",
        "    oldController.player = nil\n    oldController.view.removeFromSuperview()",
      ],
      [
        "    DispatchQueue.main.async { [weak self] in\n      self?.hasStalePlayerReference = true\n    }",
        `    DispatchQueue.main.async { [weak self, weak releasedPlayer = player.ref] in
      guard let self else { return }
      self.hasStalePlayerReference = true
      guard let releasedPlayer, self.controller.player === releasedPlayer else { return }
      self.controller.player = nil
    }`,
      ],
    ],
  );

  patch(
    "node_modules/expo-video/ios/VideoPlayer.swift",
    [
      [
        "    super.init(ref)\n    observer",
        "    super.init(ref)\n    HydraLocalPlayerLifetime.createdPlayer(ref)\n    observer",
      ],
      [
        "      ref.replaceCurrentItem(with: nil)\n    }\n  }\n\n  private var hasBeenReleased",
        "      ref.replaceCurrentItem(with: nil)\n      HydraLocalPlayerLifetime.releasedPlayer()\n    }\n  }\n\n  private var hasBeenReleased",
      ],
    ],
    diagnostics,
  );

  // iOS 27 blocked the main thread while Worklets toggled its display link.
  // Keep a 60 Hz link registered there and skip ticks without callbacks.
  patch(
    "node_modules/react-native-worklets/apple/worklets/apple/AnimationFrameQueue.mm",
    [
      [
        "  CAFrameRateRange currentFrameRate_;",
        "  CAFrameRateRange currentFrameRate_;\n  bool useSteadyDisplayLink_;",
      ],
      [
        '  if constexpr (worklets::StaticFeatureFlags::getFlag("IOS_DYNAMIC_FRAMERATE_ENABLED")) {',
        `#if TARGET_OS_IOS && !TARGET_OS_MACCATALYST
  if (@available(iOS 27.0, *)) {
    useSteadyDisplayLink_ = true;
  }
#endif
  if (useSteadyDisplayLink_) {
    displayLink_ = [WorkletsDisplayLink displayLinkWithTarget:self selector:@selector(executeQueue:)];
  } else if constexpr (worklets::StaticFeatureFlags::getFlag("IOS_DYNAMIC_FRAMERATE_ENABLED")) {`,
      ],
      [
        "  displayLink_.preferredFramesPerSecond = 120;",
        "  displayLink_.preferredFramesPerSecond = useSteadyDisplayLink_ ? 60 : 120;",
      ],
      [
        "  [displayLink_ setPaused:TRUE];\n  [displayLink_ addToRunLoop:",
        "  if (!useSteadyDisplayLink_) [displayLink_ setPaused:TRUE];\n  [displayLink_ addToRunLoop:",
      ],
      [
        "  [displayLink_ setPaused:FALSE];",
        "  if (!useSteadyDisplayLink_) [displayLink_ setPaused:FALSE];",
      ],
      [
        "  auto frameCallbacks = [self pullCallbacks];\n  [displayLink_ setPaused:TRUE];",
        "  auto frameCallbacks = [self pullCallbacks];\n  if (!useSteadyDisplayLink_) [displayLink_ setPaused:TRUE];\n  if (frameCallbacks.empty()) return;",
      ],
    ],
  );
}

module.exports = function withLocalPlaybackRecovery(config) {
  return withDangerousMod(config, [
    "ios",
    (config) => {
      const { projectRoot } = config.modRequest;
      applyLocalPlaybackRecovery(projectRoot);
      return config;
    },
  ]);
};
module.exports.applyLocalPlaybackRecovery = applyLocalPlaybackRecovery;
