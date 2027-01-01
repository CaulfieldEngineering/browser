import XCTest
@testable import YouTube

/// The sleep timer's end, by a clock the test moves; the page and the phone's volume are stood in for.
@MainActor
final class SleepTimerTests: XCTestCase {
    private final class Volume: MediaVolume {
        var fades = 0, back = 0
        var done: ((Bool) -> Void)?
        func fade(over seconds: TimeInterval, done: @escaping (Bool) -> Void) { fades += 1; self.done = done }
        func putBack() { back += 1 }
    }
    private let volume = Volume()
    private var now = Date()
    private var plays = true
    private var asked: [String] = []
    private var timer: SleepTimer!

    override func setUp() async throws {
        timer = SleepTimer()
        timer.volume = volume
        timer.clock = { [unowned self] in self.now }
        timer.page = { [unowned self] js, done in
            self.asked.append(String(js.prefix(while: { $0 != "(" })))
            done?(js.hasPrefix("__ytSleep.plays") ? self.plays : js.hasPrefix("__ytSleep.stop") ? 1 : true)
        }
    }

    private var stops: Int { asked.filter { $0 == "__ytSleep.stop" }.count }

    func testThreeHoursByTheClock() {
        timer.set(.minutes(180))
        XCTAssertEqual(timer.left, "3 h")
        now += 3600 + 55 * 60
        XCTAssertEqual(timer.left, "1 h 5 min")
        timer.look()
        now += 65 * 60 - 1
        timer.look() // woken a moment early
        XCTAssertEqual(volume.fades, 0)
        now += 11 * 60 // and then ten minutes late
        timer.look(); timer.look()
        XCTAssertEqual(volume.fades, 1)
        XCTAssertEqual(stops, 0, "the sound goes down first")
        volume.done?(true)
        XCTAssertEqual(stops, 1)
        XCTAssertEqual(timer.choice, .off)
        XCTAssertTrue(timer.asleep)
        XCTAssertEqual(timer.state["asleep"] as? Bool, true, "a page loaded anew starts nothing")
        _ = timer.heard("awake", from: nil)
        XCTAssertFalse(timer.asleep)
    }

    func testEveryChoice() {
        XCTAssertEqual(SleepTimer.minutes, [15, 30, 45, 60, 120, 180])
        for m in SleepTimer.minutes {
            timer.set(.minutes(m))
            XCTAssertEqual(timer.end, now.addingTimeInterval(Double(m) * 60))
        }
        timer.set(.endOfVideo)
        XCTAssertNil(timer.end)
        XCTAssertEqual(timer.summary, "End of this video")
        now += 9 * 3600
        timer.look()
        XCTAssertEqual(volume.fades, 0, "the page says when the video ends")
        _ = timer.heard("due", from: nil)
        XCTAssertEqual(volume.fades, 1)
    }

    func testItsTimeGoesByWithNothingPlaying() {
        timer.set(.minutes(15))
        plays = false
        now += 3600
        timer.look()
        XCTAssertEqual(volume.fades, 0)
        XCTAssertEqual(timer.choice, .off)
        XCTAssertFalse(timer.asleep, "what he plays next plays")
    }

    func testChangedWhileTheSoundGoesDown() {
        timer.set(.minutes(15))
        now += 15 * 60
        timer.look()
        timer.set(.minutes(30))
        XCTAssertEqual(volume.back, 1, "the sound is back")
        volume.done?(true)
        XCTAssertEqual(stops, 0)
        XCTAssertEqual(timer.left, "30 min")
        timer.set(.off)
        now += 3600
        timer.look()
        XCTAssertEqual(volume.fades, 1)
    }

    func testThePageStopsByItself() {
        timer.set(.minutes(15))
        _ = timer.heard("stopped", from: nil)
        XCTAssertEqual(timer.choice, .off)
        XCTAssertTrue(timer.asleep)
    }
}
