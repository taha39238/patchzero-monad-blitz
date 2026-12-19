import { describe, expect, it } from "vitest";
import { RoomManager, normalizeRoomPin } from "../roomManager";

describe("Kahoot Live Room State Machine", () => {
  it("normalizes PINs, validates join attempts, and blocks wrong PINs or locked rooms", () => {
    const rm = new RoomManager("482910");
    expect(normalizeRoomPin("482 910")).toBe("482910");

    const bad = rm.joinRoom("111111", {
      id: "0x1",
      name: "Ali",
      color: "#eab308",
      avatarId: 0,
    });
    expect(bad.ok).toBe(false);

    const good = rm.joinRoom("482 910", {
      id: "0x1",
      name: "TurboMartı",
      color: "#38bdf8",
      avatarId: 2,
    });
    expect(good.ok).toBe(true);
    if (good.ok) {
      expect(good.room.playerCount).toBe(1);
      expect(good.room.players[0].name).toBe("TurboMartı");
    }

    rm.setSettings({ locked: true });
    const lockedRes = rm.joinRoom("482910", {
      id: "0x2",
      name: "Veli",
      color: "#16a34a",
      avatarId: 1,
    });
    expect(lockedRes.ok).toBe(false);
  });

  it("supports kicking players, adding demo bots, and running LOBBY -> COUNTDOWN -> PLAYING -> PODIUM", () => {
    const rm = new RoomManager("774411");
    rm.joinRoom("774411", { id: "p1", name: "Kaptan", color: "#eab308", avatarId: 0 }, 1000);
    rm.joinRoom("774411", { id: "p2", name: "Troll", color: "#ef4444", avatarId: 1 }, 1001);
    rm.kickPlayer("p2");
    expect(rm.getPublicState().playerCount).toBe(1);

    rm.addDemoBots(4, 1002);
    expect(rm.getPublicState().playerCount).toBe(5);

    rm.setSettings({ roundDurationSec: 120 });
    const cd = rm.startCountdown(2000);
    expect(cd.phase).toBe("COUNTDOWN");
    expect(cd.countdownEndMs).toBe(5000);

    // Not yet transitioned before 3.0s
    expect(rm.tick(4000, [])).toBe(false);
    expect(rm.phase).toBe("COUNTDOWN");

    // Transitions to PLAYING at 5000
    expect(rm.tick(5100, [])).toBe(true);
    expect(rm.phase).toBe("PLAYING");
    expect(rm.matchEndMs).toBe(5100 + 120_000);

    // Transitions to PODIUM when timer expires and sorts winners cleanly
    const finished = rm.tick(130_000, [
      { id: "p1", name: "Kaptan", units: 420, chunks: 2 },
      { id: "bot-lobby-1", name: "TurboMartı", units: 680, chunks: 3 },
    ]);
    expect(finished).toBe(true);
    expect(rm.phase).toBe("PODIUM");
    expect(rm.podium[0].id).toBe("bot-lobby-1");
    expect(rm.podium[0].rank).toBe(1);
    expect(rm.podium[1].id).toBe("p1");
    expect(rm.podium[1].rank).toBe(2);

    // Reset generates clean LOBBY
    const reset = rm.resetToLobby({ keepPlayers: true, newPin: false });
    expect(reset.phase).toBe("LOBBY");
    expect(reset.podium).toHaveLength(0);
    expect(reset.playerCount).toBe(5);
  });
});
