const { withAppDelegate } = require("expo/config-plugins");

const install = "    installHydraExceptionLogger()";
const logger = String.raw`
private func installHydraExceptionLogger() {
  NSSetUncaughtExceptionHandler { exception in
    let original = exception.userInfo?["RCTTurboModuleOriginalException"] as? NSException
    let reason = (exception.reason ?? "Unknown reason").replacingOccurrences(
      of: #"https?://[^\s]+"#,
      with: "[URL]",
      options: .regularExpression
    )
    let stack = (original ?? exception).callStackSymbols.prefix(24).joined(separator: "\n")
    let timestamp = ISO8601DateFormatter().string(from: Date())
    let report = "\(timestamp) \(exception.name.rawValue): \(reason.prefix(4096))\n\(stack)\n"
    if let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first {
      try? report.write(
        to: documents.appendingPathComponent("hydra-native-crash.log"),
        atomically: true,
        encoding: .utf8
      )
    }
  }
}
`;

module.exports = function withLocalCrashDiagnostics(config) {
  return withAppDelegate(config, (config) => {
    const { modResults } = config;
    if (modResults.contents.includes(install)) return config;
    const startup = "    let delegate = ReactNativeDelegate()";
    if (
      modResults.language !== "swift" ||
      !modResults.contents.includes(startup)
    ) {
      throw new Error(
        "Could not find Hydra's Swift app startup for crash diagnostics.",
      );
    }
    modResults.contents =
      "import Foundation\n" +
      modResults.contents.replace(startup, `${install}\n${startup}`) +
      logger;
    return config;
  });
};
