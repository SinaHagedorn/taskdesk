import XCTest
@testable import Taskdesk

/// The Taskdesk network (MeshNet.swift, docs/mesh.md): the join code, the node's answer and where requests go.
final class MeshNetTests: XCTestCase {
    private let token = String(repeating: "t", count: 48)
    private let key = String(repeating: "k", count: 48)

    override func tearDown() { MeshNet.setCurrentForTests(nil); MeshNet.resetWatchForTests(front: true) }

    private func join(_ q: String) -> Pairing? { Pairing.from(url: URL(string: "taskdesk://join?\(q)")!) }

    func testJoinCode() throws {
        // As server/mesh.ts writes it (URLSearchParams: the control URL percent-encoded).
        let p = try XCTUnwrap(join("control=https%3A%2F%2F192.0.2.10.sslip.io&target=taskdesk%3A5272&key=\(key)&token=\(token)"))
        XCTAssertEqual(p.mesh, MeshServer(control: "https://192.0.2.10.sslip.io", target: "taskdesk:5272"))
        XCTAssertEqual(p.host, "taskdesk")
        XCTAssertEqual(p.port, 5272)
        XCTAssertEqual(p.token, token)
        XCTAssertEqual(p.joinKey, key)
        XCTAssertEqual(p.label, "192.0.2.10.sslip.io (Taskdesk network)")
        XCTAssertNotNil(join("control=https://mesh.example.com:8443&target=taskdesk.mesh.internal:5272&key=\(key)&token=\(token)"))
    }

    func testJoinCodeRefused() {
        let ok = "target=taskdesk:5272&key=\(key)&token=\(token)"
        XCTAssertNil(join("control=http://mesh.example.com&\(ok)"), "the control connection must be TLS")
        XCTAssertNil(join("control=https://mesh.example.com/evil&\(ok)"), "no path")
        XCTAssertNil(join("control=https://user@mesh.example.com&\(ok)"))
        XCTAssertNil(join("\(ok)"), "no control")
        XCTAssertNil(join("control=https://mesh.example.com&target=taskdesk&key=\(key)&token=\(token)"), "target needs a port")
        XCTAssertNil(join("control=https://mesh.example.com&target=a/b:5272&key=\(key)&token=\(token)"))
        XCTAssertNil(join("control=https://mesh.example.com&target=taskdesk:5272&token=\(token)"), "no key")
        XCTAssertNil(join("control=https://mesh.example.com&target=taskdesk:5272&key=\(key)&token=short"), "short token")
        XCTAssertNil(Pairing.from(url: URL(string: "https://join?control=https://mesh.example.com&\(ok)")!))
    }

    func testTailscaleLinkUnchanged() throws {
        let p = try XCTUnwrap(Pairing.from(url: URL(string: "taskdesk://pair?host=100.64.0.1&port=5272&token=\(token)")!))
        XCTAssertNil(p.mesh)
        XCTAssertEqual(p.baseURL, URL(string: "http://100.64.0.1:5272"))
        XCTAssertNil(Pairing.from(url: URL(string: "taskdesk://pair?host=192.0.2.1&token=\(token)")!), "Tailscale links stay tailnet only")
        let r = try XCTUnwrap(API(pairing: p).request("/api/tasks"))
        XCTAssertNil(r.value(forHTTPHeaderField: MeshNet.header))
    }

    func testNodeAnswer() {
        let secret = String(repeating: "ab", count: 32)
        XCTAssertEqual(MeshNet.endpoint(from: #"{"listen":"127.0.0.1:50123","secret":"\#(secret)","ip":"100.64.0.7"}"#),
                       MeshNet.Endpoint(listen: "127.0.0.1:50123", secret: secret, ip: "100.64.0.7"))
        XCTAssertNil(MeshNet.endpoint(from: #"{"listen":"0.0.0.0:50123","secret":"\#(secret)"}"#), "loopback only")
        XCTAssertNil(MeshNet.endpoint(from: #"{"listen":"127.0.0.1:50123","secret":"x"}"#))
        XCTAssertNil(MeshNet.endpoint(from: "not json"))
    }

    func testRequestsGoThroughTheNode() throws {
        let p = try XCTUnwrap(join("control=https://mesh.example.com&target=taskdesk:5272&key=\(key)&token=\(token)"))
        let api = API(pairing: p)
        // Stopped: a placeholder on loopback, no secret.
        let early = try XCTUnwrap(api.mediaRequest("/home/alice/a.png"))
        XCTAssertEqual(early.url?.host, "127.0.0.1")
        XCTAssertNil(early.value(forHTTPHeaderField: MeshNet.header))

        let secret = String(repeating: "cd", count: 32)
        MeshNet.setCurrentForTests(MeshNet.Endpoint(listen: "127.0.0.1:50123", secret: secret, ip: ""))
        let r = try XCTUnwrap(api.request("/api/tasks"))
        XCTAssertEqual(r.url?.absoluteString, "http://127.0.0.1:50123/api/tasks")
        XCTAssertEqual(r.value(forHTTPHeaderField: MeshNet.header), secret)
        XCTAssertEqual(r.value(forHTTPHeaderField: "Authorization"), "Bearer \(token)")
        XCTAssertEqual(api.liveSocketRequest("/live/abc")?.url?.absoluteString, "ws://127.0.0.1:50123/live/abc")
        XCTAssertEqual(api.liveSocketRequest("/live/abc")?.value(forHTTPHeaderField: MeshNet.header), secret)

        // The node started again on another port: a request built before goes to the new one.
        let fresh = api.fresh(early)
        XCTAssertEqual(fresh.url?.host, "127.0.0.1")
        XCTAssertEqual(fresh.url?.port, 50123)
        XCTAssertEqual(fresh.url?.path, "/media")
        XCTAssertTrue(fresh.url?.query?.contains("path=") == true)
        XCTAssertEqual(fresh.value(forHTTPHeaderField: MeshNet.header), secret)
    }

    func testStateFolderPerServer() {
        let a = MeshNet.stateDir(MeshServer(control: "https://a.example.com", target: "taskdesk:5272"))
        let b = MeshNet.stateDir(MeshServer(control: "https://b.example.com:8443", target: "taskdesk:5272"))
        XCTAssertNotEqual(a, b)
        XCTAssertEqual(a.lastPathComponent, "a.example.com")
        XCTAssertTrue(["iphone", "ipad"].contains(MeshNet.hostname))
    }
    /// A change of the phone's network (Wi-Fi to mobile data) is told to the running node, which keeps running with
    /// the same port and secret; the first report is only remembered, the same network twice changes nothing, a lost
    /// network is told as "" (the node waits), and the app is asked to load at once once there is a network again.
    func testNetworkChangeIsToldToTheRunningNode() {
        MeshNet.resetWatchForTests(front: false)
        var told: [String] = []
        let keep = MeshNet.tell
        MeshNet.tell = { told.append($0) }
        defer { MeshNet.tell = keep }
        let server = MeshServer(control: "https://mesh.example.com", target: "taskdesk:5272")
        let node = MeshNet.Endpoint(listen: "127.0.0.1:50123", secret: String(repeating: "cd", count: 32), ip: "")
        MeshNet.setCurrentForTests(node, server: server)
        let reload = expectation(forNotification: MeshNet.changed, object: nil)
        MeshNet.networkChanged(to: "satisfied|en0/wifi|192.168.1.1", usable: true, primary: "en0")
        MeshNet.networkChanged(to: "satisfied|en0/wifi|192.168.1.1", usable: true, primary: "en0")
        XCTAssertEqual(told, [])
        XCTAssertFalse(MeshNet.settling)
        MeshNet.networkChanged(to: "unsatisfied||", usable: false)
        MeshNet.networkChanged(to: "satisfied|pdp_ip0/cellular|", usable: true, primary: "pdp_ip0")
        XCTAssertEqual(told, ["", "pdp_ip0"])
        XCTAssertEqual(MeshNet.current, node, "the node keeps running")
        XCTAssertTrue(MeshNet.settling)
        wait(for: [reload], timeout: 2)
    }

    /// Right after a network change a request without an answer does not start the node again: it is finding its
    /// new path. A forced start still goes.
    func testNoStartAgainWhileTheNodeSettles() {
        MeshNet.resetWatchForTests(front: false)
        let keep = MeshNet.tell
        MeshNet.tell = { _ in }
        defer { MeshNet.tell = keep }
        let server = MeshServer(control: "https://mesh.example.com", target: "taskdesk:5272")
        let node = MeshNet.Endpoint(listen: "127.0.0.1:50123", secret: String(repeating: "cd", count: 32), ip: "")
        MeshNet.setCurrentForTests(node, server: server)
        MeshNet.networkChanged(to: "satisfied|en0/wifi|192.168.1.1", usable: true, primary: "en0")
        MeshNet.networkChanged(to: "satisfied|pdp_ip0/cellular|", usable: true, primary: "pdp_ip0")
        MeshNet.restart(server, reason: "test")
        XCTAssertEqual(MeshNet.current, node)
        MeshNet.restart(server, reason: "test", force: true)
        XCTAssertNil(MeshNet.current)
    }

    /// A request without an answer starts the node again, but not more often than every `retryGap` seconds; a node
    /// of another server is left alone.
    func testFailedRequestStartsTheNodeAgainOnce() {
        MeshNet.resetWatchForTests(front: false)
        let server = MeshServer(control: "https://mesh.example.com", target: "taskdesk:5272")
        let node = MeshNet.Endpoint(listen: "127.0.0.1:50123", secret: String(repeating: "cd", count: 32), ip: "")
        MeshNet.setCurrentForTests(node, server: server)
        MeshNet.restart(MeshServer(control: "https://other.example.com", target: "taskdesk:5272"), reason: "test")
        XCTAssertEqual(MeshNet.current, node)
        MeshNet.restart(server, reason: "test")
        XCTAssertNil(MeshNet.current)
        MeshNet.setCurrentForTests(node, server: server)
        MeshNet.restart(server, reason: "test")
        XCTAssertEqual(MeshNet.current, node, "again within retryGap: left running")
        MeshNet.restart(server, reason: "test", force: true)
        XCTAssertNil(MeshNet.current)
    }
}
