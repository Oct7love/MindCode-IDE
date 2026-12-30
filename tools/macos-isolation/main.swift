// C2 lab helper. Serial output is the only guest channel. No IDE/IPC entry point.
import Darwin
import Foundation
import Virtualization

func event(_ message: String) {
    FileHandle.standardError.write(Data((message + "\n").utf8))
}

final class Runner: NSObject, VZVirtualMachineDelegate {
    let machine: VZVirtualMachine
    var signals: [DispatchSourceSignal] = []
    var stopping = false
    var forced = false

    init(kernel: URL, ramdisk: URL) throws {
        let boot = VZLinuxBootLoader(kernelURL: kernel)
        boot.initialRamdiskURL = ramdisk
        boot.commandLine = "console=hvc0 rdinit=/init panic=-1 quiet loglevel=3"
        let serial = VZVirtioConsoleDeviceSerialPortConfiguration()
        serial.attachment = VZFileHandleSerialPortAttachment(
            fileHandleForReading: nil, fileHandleForWriting: .standardOutput)
        let config = VZVirtualMachineConfiguration()
        config.bootLoader = boot
        config.cpuCount = 2
        config.memorySize = 2 * 1024 * 1024 * 1024
        config.serialPorts = [serial]
        config.entropyDevices = [VZVirtioEntropyDeviceConfiguration()]
        config.storageDevices = []
        config.networkDevices = []
        config.directorySharingDevices = []
        config.socketDevices = []
        try config.validate()
        machine = VZVirtualMachine(configuration: config)
        super.init()
        machine.delegate = self
        event("CONFIG cpu=2 memoryMiB=2048 disks=0 network=0 shares=0 sockets=0")
    }

    func finish(_ reason: String) -> Never {
        guard machine.state == .stopped else {
            event("UNKNOWN " + reason)
            exit(2)
        }
        event("STOPPED " + reason)
        exit(0)
    }

    func guestDidStop(_ virtualMachine: VZVirtualMachine) {
        finish(stopping ? "cancelled" : "guest")
    }

    func virtualMachine(_ virtualMachine: VZVirtualMachine, didStopWithError error: Error) {
        event("ERROR " + error.localizedDescription)
        exit(2)
    }

    func force() {
        if machine.state == .stopped { finish("cancelled") }
        guard !forced, machine.canStop else { return }
        forced = true
        machine.stop { error in
            if let error = error { event("ERROR " + error.localizedDescription); exit(2) }
            self.finish("forced")
        }
    }

    func cancel() {
        guard !stopping else { return }
        stopping = true
        event("STOPPING")
        if machine.canRequestStop { try? machine.requestStop() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { self.force() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 6) {
            event("UNKNOWN shutdown deadline")
            exit(2)
        }
    }

    func start() {
        for sig in [SIGTERM, SIGINT, SIGHUP, SIGPIPE] {
            signal(sig, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: sig, queue: .main)
            source.setEventHandler { self.cancel() }
            source.resume()
            signals.append(source)
        }
        let parent = getppid()
        let watch = DispatchSource.makeTimerSource(queue: .main)
        watch.schedule(deadline: .now() + 1, repeating: 1)
        watch.setEventHandler {
            if parent == 1 || getppid() != parent { self.cancel() }
        }
        watch.resume()
        DispatchQueue.main.asyncAfter(deadline: .now() + 80) {
            watch.cancel()
            self.cancel()
        }
        machine.start { result in
            switch result {
            case .success:
                event("STARTED")
                if self.stopping { self.force() }
            case .failure(let error):
                event("ERROR " + error.localizedDescription)
                exit(2)
            }
        }
    }
}

if CommandLine.arguments == [CommandLine.arguments[0], "--check"] {
    exit(VZVirtualMachine.isSupported ? 0 : 2)
}
guard CommandLine.arguments.count == 3, VZVirtualMachine.isSupported else {
    event("UNAVAILABLE: needs a supported Mac and an entitled helper, kernel and initramfs")
    exit(2)
}
do {
    let runner = try Runner(kernel: URL(fileURLWithPath: CommandLine.arguments[1]),
                            ramdisk: URL(fileURLWithPath: CommandLine.arguments[2]))
    runner.start()
    dispatchMain()
} catch {
    event("ERROR " + String(describing: error))
    exit(2)
}
