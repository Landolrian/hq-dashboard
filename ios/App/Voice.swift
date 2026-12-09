import Foundation
import Speech
import AVFoundation

/// Speech to text. Stops by itself after a short pause, or when the mic button is tapped again.
final class Voice {
    private let engine = AVAudioEngine()
    private var task: SFSpeechRecognitionTask?
    private var req: SFSpeechAudioBufferRecognitionRequest?
    private var cont: CheckedContinuation<String, Error>?
    private var best = ""
    private var quiet: Timer?

    func listen(partial: @escaping (String) -> Void) async throws -> String {
        stop()
        let auth = await withCheckedContinuation { c in SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0) } }
        guard auth == .authorized else { throw Msg("Speech is off. Turn it on in Settings > Dashboard.") }
        guard await AVAudioApplication.requestRecordPermission() else { throw Msg("The microphone is off. Turn it on in Settings > Dashboard.") }
        guard let rec = SFSpeechRecognizer(locale: Locale(identifier: "en-US")), rec.isAvailable else { throw Msg("Speech is not available right now.") }
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.record, mode: .measurement, options: .duckOthers)
        try session.setActive(true, options: .notifyOthersOnDeactivation)
        let r = SFSpeechAudioBufferRecognitionRequest(); r.shouldReportPartialResults = true
        if rec.supportsOnDeviceRecognition { r.requiresOnDeviceRecognition = true }
        req = r; best = ""
        let input = engine.inputNode
        input.installTap(onBus: 0, bufferSize: 1024, format: input.outputFormat(forBus: 0)) { b, _ in r.append(b) }
        engine.prepare(); try engine.start()
        return try await withCheckedThrowingContinuation { c in
            cont = c
            task = rec.recognitionTask(with: r) { [weak self] res, err in
                guard let self else { return }
                if let res { self.best = res.bestTranscription.formattedString; partial(self.best); self.armQuiet(2.0) }
                if err != nil || res?.isFinal == true { self.finish() }
            }
            DispatchQueue.main.async { self.armQuiet(6) }   // nothing said at all
            DispatchQueue.main.asyncAfter(deadline: .now() + 60) { [weak self] in self?.finish() }
        }
    }
    private func armQuiet(_ s: Double) {
        DispatchQueue.main.async { self.quiet?.invalidate(); self.quiet = Timer.scheduledTimer(withTimeInterval: s, repeats: false) { [weak self] _ in self?.finish() } }
    }
    func stop() { finish() }
    private func finish() {
        quiet?.invalidate(); quiet = nil
        if engine.isRunning { engine.stop(); engine.inputNode.removeTap(onBus: 0) }
        req?.endAudio(); task?.cancel(); task = nil; req = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        if let c = cont { cont = nil; c.resume(returning: best) }
    }
}
