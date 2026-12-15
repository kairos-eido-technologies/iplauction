import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createRoom,
  executeHostAction,
  generateRoomEvaluations,
  getRoomSnapshot,
  joinOrUpdateMember,
  passCurrentLot,
  placeBid,
  proposeTrade,
  respondToTrade,
  sendChatMessage,
  submitPlayingXI,
} from "@/lib/server/auction-engine";
import { parsePlayersCsv } from "@/lib/csv-import";
import { computeNextValidBidLakhs } from "@/lib/format";

describe("Kairos IPL Auction Engine End-to-End", () => {
  it("runs full lifecycle: create, join, spectator overflow, atomic bid, pause/resume, undo, sold, XI & AI ranking", async () => {
    // 1. Create room with 2 enabled franchises to test spectator overflow too
    const created = await createRoom({
      roomName: "Test Premier Room",
      hostDisplayName: "HostAlice",
      hostFranchiseCode: "CSK",
      settings: {
        seasonPool: "ipl-2025-mega",
        startingPurseLakhs: 12000,
        minSquadSize: 12,
        maxSquadSize: 15,
        maxOverseas: 12,
        basePriceMode: "standard",
        bidIncrementMode: "ipl_tiered",
        timerDurationSec: 15,
        auctionFormat: "marquee_first",
        enabledFranchises: ["CSK", "MI"],
        roastLevel: "savage",
        tradeCardsPerTeam: 3,
      },
    });

    const code = created.snapshot.room.code;
    const hostToken = created.participantToken;
    expect(code).toHaveLength(6);
    expect(created.snapshot.members[0].franchiseCode).toBe("CSK");

    // 2. Second player claims MI; third tries CSK (fails), then joins as spectator
    const p2 = await joinOrUpdateMember({
      code,
      displayName: "Bob",
      role: "player",
      franchiseCode: "MI",
    });
    expect(p2.snapshot.room.status).toBe("ready");

    await expect(
      joinOrUpdateMember({
        code,
        displayName: "Charlie",
        role: "player",
        franchiseCode: "CSK",
      })
    ).rejects.toThrow(/already occupied/i);

    const spec = await joinOrUpdateMember({
      code,
      displayName: "Charlie",
      role: "player",
      franchiseCode: null,
    });
    expect(
      spec.snapshot.members.find((m) => m.id === spec.memberId)?.role
    ).toBe("spectator");

    // Spectator cannot bid or execute host actions
    await expect(
      executeHostAction(code, p2.participantToken, { action: "start_auction" })
    ).rejects.toThrow(/only the room host/i);

    // 3. Start auction
    const started = await executeHostAction(code, hostToken, {
      action: "start_auction",
    });
    expect(started.room.status).toBe("in_progress");
    expect(started.auction.lotStatus).toBe("bidding");

    // Spectator cannot bid
    await expect(
      placeBid({ code, participantToken: spec.participantToken })
    ).rejects.toThrow(/only franchise owners/i);

    const activeLot = started.lots[started.auction.currentLotIndex];
    const base1 = activeLot.basePriceLakhs;
    const expectedBid2 = computeNextValidBidLakhs(base1, base1, true, "ipl_tiered");

    // 4. Atomic bidding & undo
    const bid1 = await placeBid({ code, participantToken: p2.participantToken });
    expect(bid1.amountLakhs).toBe(base1);

    // Same team cannot outbid self
    await expect(
      placeBid({ code, participantToken: p2.participantToken })
    ).rejects.toThrow(/already hold the highest bid/i);

    const bid2 = await placeBid({ code, participantToken: hostToken });
    expect(bid2.amountLakhs).toBe(expectedBid2);

    // Concurrent simultaneous bid test: both players bid at once -> exactly 1 succeeds, 1 rejected cleanly
    const [rA, rB] = await Promise.allSettled([
      placeBid({ code, participantToken: p2.participantToken }),
      placeBid({ code, participantToken: p2.participantToken }),
    ]);
    const fulfilledCount = [rA, rB].filter((r) => r.status === "fulfilled").length;
    expect(fulfilledCount).toBe(1);

    // Pause & verify bid rejected while paused
    await executeHostAction(code, hostToken, { action: "pause_auction" });
    await expect(
      placeBid({ code, participantToken: p2.participantToken })
    ).rejects.toThrow(/not currently active/i);

    // Resume & undo last bid (reverts MI's 3rd bid back to CSK's expectedBid2)
    await executeHostAction(code, hostToken, { action: "resume_auction" });
    const afterUndo1 = await executeHostAction(code, hostToken, {
      action: "correct_mistake",
      mode: "undo_last_bid",
    });
    expect(afterUndo1.auction.currentBidLakhs).toBe(expectedBid2);
    expect(afterUndo1.auction.highestBidderFranchise).toBe("CSK");

    // Undo once more -> back to MI's base1
    const afterUndo = await executeHostAction(code, hostToken, {
      action: "correct_mistake",
      mode: "undo_last_bid",
    });
    expect(afterUndo.auction.currentBidLakhs).toBe(base1);
    expect(afterUndo.auction.highestBidderFranchise).toBe("MI");

    // Host passes -> since all other owners passed, lot settles to MI!
    const afterPass = await passCurrentLot({
      code,
      participantToken: hostToken,
    });
    expect(afterPass.auction.lotStatus).toBe("sold");
    expect(afterPass.squads).toHaveLength(1);
    expect(afterPass.squads[0].franchiseCode).toBe("MI");

    // Revert sale mistake test
    const reverted = await executeHostAction(code, hostToken, {
      action: "correct_mistake",
      mode: "revert_last_sale",
    });
    expect(reverted.squads).toHaveLength(0);
    expect(reverted.auction.lotStatus).toBe("bidding");

    // Complete buy for MI across 12 players & CSK across 12 players to test XI + AI Ranking
    for (let i = 0; i < 12; i++) {
      await placeBid({ code, participantToken: p2.participantToken });
      await passCurrentLot({ code, participantToken: hostToken });
      await executeHostAction(code, hostToken, { action: "next_player" });
    }
    for (let i = 0; i < 12; i++) {
      await placeBid({ code, participantToken: hostToken });
      await passCurrentLot({ code, participantToken: p2.participantToken });
      await executeHostAction(code, hostToken, { action: "next_player" });
    }

    // Chat test
    const afterChat = await sendChatMessage({
      code,
      participantToken: spec.participantToken,
      messageType: "text",
      content: "What a steal!",
    });
    expect(afterChat.chatMessages.some((m) => m.content === "What a steal!")).toBe(
      true
    );

    // End auction & submit Playing XI
    const ended = await executeHostAction(code, hostToken, {
      action: "end_auction",
    });
    expect(ended.room.status).toBe("completed");

    const snap = (await getRoomSnapshot(code, hostToken)).snapshot;
    const miSquad = snap.squads.filter((s) => s.franchiseCode === "MI");
    expect(miSquad.length).toBeGreaterThanOrEqual(12);

    // Ensure valid <=4 overseas in XI selection for test
    const playersMap = new Map(snap.players.map((p) => [p.id, p]));
    const domestic = miSquad.filter((s) => !playersMap.get(s.playerId)?.isOverseas);
    const overseas = miSquad.filter((s) => playersMap.get(s.playerId)?.isOverseas);
    const chosenXI = [...domestic, ...overseas].slice(0, 11).map((s) => s.playerId);
    const impact = miSquad.find((s) => !chosenXI.includes(s.playerId))!.playerId;

    // Only submit if <=4 overseas in chosenXI (otherwise test validation!)
    const osInChosen = chosenXI.filter((id) => playersMap.get(id)?.isOverseas).length;
    if (osInChosen <= 4) {
      const xiSnap = await submitPlayingXI({
        code,
        participantToken: p2.participantToken,
        playerIds: chosenXI,
        captainId: chosenXI[0],
        viceCaptainId: chosenXI[1],
        impactPlayerId: impact,
      });
      expect(xiSnap.submissions).toHaveLength(1);
    }

    // Generate AI Cricket Analyst rankings
    const ranked = await generateRoomEvaluations({
      code,
      participantToken: hostToken,
      roastLevel: "no_mercy",
    });
    expect(ranked.evaluations).toHaveLength(2);
    expect(ranked.evaluations[0].rank).toBe(1);
    expect(ranked.evaluations[1].rank).toBe(2);
    expect(ranked.evaluations[0].roast.length).toBeGreaterThan(20);
    expect(ranked.evaluations[0].playingXiScore).toBeGreaterThan(0);
    expect(ranked.evaluations[0].impactPlayerScore).toBeGreaterThan(0);
    expect(ranked.evaluations[0].overallSquadScore).toBeGreaterThan(0);
    expect(ranked.evaluations[0].recommendedCaptain).toBeTruthy();
    expect(ranked.evaluations[0].captainVerdict.length).toBeGreaterThan(10);
  });

  it("parses CSV players without inventing missing stats", () => {
    const csv = `name,country,role,base_price_lakhs,matches,runs,wickets
Test Batter,India,BAT,100,45,1200,
Mystery Bowler,Afghanistan,BOWL,50,12,,18`;
    const parsed = parsePlayersCsv(csv);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].stats.wickets).toBeNull();
    expect(parsed[1].isOverseas).toBe(true);
    expect(parsed[1].stats.runs).toBeNull();
  });

  it("loads official IPL 2027 retained squads, purses, and 39-set auction order", async () => {
    const official = await createRoom({
      roomName: "IPL 2027 Official Goa",
      hostDisplayName: "HostCSK",
      hostFranchiseCode: "CSK",
      settings: {
        seasonPool: "ipl-2027-official",
        startingPurseLakhs: 12000,
        minSquadSize: 15,
        maxSquadSize: 25,
        maxOverseas: 8,
        basePriceMode: "standard",
        bidIncrementMode: "ipl_tiered",
        timerDurationSec: 15,
        auctionFormat: "standard",
        enabledFranchises: ["CSK", "LSG", "MI", "RCB", "GT"],
        roastLevel: "savage",
        tradeCardsPerTeam: 3,
      },
    });

    const code = official.snapshot.room.code;
    // CSK pre-loaded with 19 retained players and 2805L (₹28.05 Cr) remaining purse
    const cskOwner = official.snapshot.members.find((m) => m.franchiseCode === "CSK")!;
    expect(cskOwner.purseRemainingLakhs).toBe(2805);
    expect(official.snapshot.squads.filter((s) => s.franchiseCode === "CSK" && s.isRetained)).toHaveLength(19);

    // 282 auction players in strict Base-Price Sets (Set 1: 2CR -> Set 8: 30L)
    expect(official.snapshot.lots).toHaveLength(282);
    expect(official.snapshot.lots[0].setNo).toBe(1);
    expect(official.snapshot.lots[0].setCode).toBe("2CR");
    expect(official.snapshot.lots[0].basePriceLakhs).toBe(200);
    expect(official.snapshot.lots[281].setNo).toBe(8);
    expect(official.snapshot.lots[281].setCode).toBe("30L");
    expect(official.snapshot.lots[281].basePriceLakhs).toBe(30);

    // LSG joins and gets 18 retained players and 4745L (₹47.45 Cr)
    const lsg = await joinOrUpdateMember({
      code,
      displayName: "LSGOwner",
      role: "player",
      franchiseCode: "LSG",
    });
    const lsgMember = lsg.snapshot.members.find((m) => m.franchiseCode === "LSG")!;
    expect(lsgMember.purseRemainingLakhs).toBe(4745);
    expect(lsg.snapshot.squads.filter((s) => s.franchiseCode === "LSG" && s.isRetained)).toHaveLength(18);

    // GT has 22 retained players & 875L (₹8.75 Cr) -> can only buy max 3 more players (25 limit)
    const gt = await joinOrUpdateMember({
      code,
      displayName: "GTOwner",
      role: "player",
      franchiseCode: "GT",
    });

    // Start auction -> opens randomly within Set 1 (2CR)
    const started = await executeHostAction(code, official.participantToken, {
      action: "start_auction",
    });
    const pMap = new Map(started.players.map((p) => [p.id, p]));
    const firstLot = started.lots[started.auction.currentLotIndex];
    expect(firstLot.setNo).toBe(1);
    expect(firstLot.setCode).toBe("2CR");
    expect(firstLot.basePriceLakhs).toBe(200);

    // Next player stays strictly inside Set 1 (2CR) until Set 1 is exhausted
    await placeBid({ code, participantToken: lsg.participantToken });
    const afterCskPass = await passCurrentLot({
      code,
      participantToken: official.participantToken,
    });
    expect(afterCskPass.auction.lotStatus).toBe("bidding");
    const soldSnap = await passCurrentLot({
      code,
      participantToken: gt.participantToken,
    });
    expect(soldSnap.auction.lotStatus).toBe("sold");
    expect(soldSnap.auction.autoAdvanceAt).toBeTruthy();

    const nextInSet1 = await executeHostAction(code, official.participantToken, {
      action: "next_player",
    });
    expect(nextInSet1.lots[nextInSet1.auction.currentLotIndex].setNo).toBe(1);
    expect(nextInSet1.lots[nextInSet1.auction.currentLotIndex].setCode).toBe("2CR");

    // Jump to Set 4 (1CR) -> random player from Set 4
    const jumped = await executeHostAction(code, official.participantToken, {
      action: "jump_to_set",
      setNo: 4,
    });
    expect(jumped.lots[jumped.auction.currentLotIndex].setCode).toBe("1CR");
    expect(pMap.get(jumped.auction.currentPlayerId!)?.setNo).toBe(4);

    // Jump to Set 8 (30L domestic pool) and verify 25-player limit blocks GT after 3 buys (22 + 3 = 25)
    await executeHostAction(code, official.participantToken, {
      action: "jump_to_set",
      setNo: 8,
    });
    for (let i = 0; i < 3; i++) {
      await placeBid({ code, participantToken: gt.participantToken });
      await executeHostAction(code, official.participantToken, { action: "next_player" });
    }
    await expect(
      placeBid({ code, participantToken: gt.participantToken })
    ).rejects.toThrow(/Squad Full/i);

    // End auction & test auto-evaluation when CSK, LSG, and GT all submit Playing XI + Bench
    await executeHostAction(code, official.participantToken, { action: "end_auction" });
    const snapDone = (await getRoomSnapshot(code, official.participantToken)).snapshot;
    const pDoneMap = new Map(snapDone.players.map((p) => [p.id, p]));
    const pickValidXI = (franchise: "CSK" | "LSG" | "GT") => {
      const sq = snapDone.squads.filter((s) => s.franchiseCode === franchise);
      const dom = sq.filter((s) => !pDoneMap.get(s.playerId)?.isOverseas);
      const os = sq.filter((s) => pDoneMap.get(s.playerId)?.isOverseas);
      const xi = [...dom.slice(0, 8), ...os.slice(0, 3)].slice(0, 11).map((s) => s.playerId);
      const imp = sq.find((s) => !xi.includes(s.playerId))!.playerId;
      return { xi, imp };
    };

    const cskPick = pickValidXI("CSK");
    const afterCskXi = await submitPlayingXI({
      code,
      participantToken: official.participantToken,
      playerIds: cskPick.xi,
      captainId: cskPick.xi[0],
      viceCaptainId: cskPick.xi[1],
      impactPlayerId: cskPick.imp,
    });
    expect(afterCskXi.evaluations).toHaveLength(0);

    const lsgPick = pickValidXI("LSG");
    const afterLsgXi = await submitPlayingXI({
      code,
      participantToken: lsg.participantToken,
      playerIds: lsgPick.xi,
      captainId: lsgPick.xi[0],
      viceCaptainId: lsgPick.xi[1],
      impactPlayerId: lsgPick.imp,
    });
    expect(afterLsgXi.evaluations).toHaveLength(0);

    const gtPick = pickValidXI("GT");
    const afterGtXi = await submitPlayingXI({
      code,
      participantToken: gt.participantToken,
      playerIds: gtPick.xi,
      captainId: gtPick.xi[0],
      viceCaptainId: gtPick.xi[1],
      impactPlayerId: gtPick.imp,
    });
    // All 3 teams locked -> AI Rank Reveal triggered automatically!
    expect(afterGtXi.evaluations).toHaveLength(3);
    expect(afterGtXi.evaluations[0].rank).toBe(1);
    expect(afterGtXi.evaluations[0].selectedCaptain).toBeTruthy();
    expect(afterGtXi.evaluations[0].recommendedCaptain).toBeTruthy();
    expect(afterGtXi.evaluations[0].impactVerdict.length).toBeGreaterThan(10);
    expect(afterGtXi.evaluations[0].overallSquadVerdict.length).toBeGreaterThan(10);
    expect(afterGtXi.evaluations[0].captainVerdict.length).toBeGreaterThan(10);

    // Verify all-auction pool includes 184 retained + 282 auction = 466 lots
    const allPool = await createRoom({
      roomName: "IPL 2027 Full Re-Auction",
      hostDisplayName: "HostAll",
      hostFranchiseCode: "MI",
      settings: {
        seasonPool: "ipl-2027-all-auction",
        startingPurseLakhs: 12000,
        minSquadSize: 15,
        maxSquadSize: 25,
        maxOverseas: 8,
        basePriceMode: "standard",
        bidIncrementMode: "ipl_tiered",
        timerDurationSec: 15,
        auctionFormat: "standard",
        enabledFranchises: ["CSK", "MI"],
        roastLevel: "savage",
        tradeCardsPerTeam: 3,
      },
    });
    expect(allPool.snapshot.lots).toHaveLength(466);
    expect(allPool.snapshot.lots[0].setCode).toBe("2CR");
    expect(allPool.snapshot.lots[0].basePriceLakhs).toBe(200);
    expect(allPool.snapshot.lots[465].setCode).toBe("30L");
    expect(allPool.snapshot.squads).toHaveLength(0);
  });

  it("supports dynamic Trade Cards, live & paused 3-minute pinned chat trades (retained & bought), and auto-expiry", async () => {
    const created = await createRoom({
      roomName: "Trade Test Room",
      hostDisplayName: "HostCSK",
      hostFranchiseCode: "CSK",
      settings: {
        seasonPool: "ipl-2027-official",
        startingPurseLakhs: 12000,
        minSquadSize: 15,
        maxSquadSize: 25,
        maxOverseas: 8,
        basePriceMode: "standard",
        bidIncrementMode: "ipl_tiered",
        timerDurationSec: 15,
        auctionFormat: "standard",
        enabledFranchises: ["CSK", "MI"],
        roastLevel: "savage",
        tradeCardsPerTeam: 4,
      },
    });
    const code = created.snapshot.room.code;
    const hostToken = created.participantToken;
    expect(created.snapshot.settings.tradeCardsPerTeam).toBe(4);

    // Host updates trade cards dynamically to 3
    const updatedCards = await executeHostAction(code, hostToken, {
      action: "set_trade_cards",
      tradeCardsPerTeam: 3,
    });
    expect(updatedCards.settings.tradeCardsPerTeam).toBe(3);

    const mi = await joinOrUpdateMember({
      code,
      displayName: "OwnerMI",
      role: "player",
      franchiseCode: "MI",
    });

    // Cannot trade before auction starts
    const cskRetained = mi.snapshot.squads.find((s) => s.franchiseCode === "CSK")!;
    await expect(
      proposeTrade({
        code,
        participantToken: hostToken,
        targetFranchise: null,
        offerPlayerIds: [cskRetained.playerId],
        offerCashLakhs: 0,
        requestPlayerIds: [],
        requestCashLakhs: 500,
      })
    ).rejects.toThrow(/live or paused/i);

    // Start live auction & buy 1 player for MI so we test both retained and bought trades
    await executeHostAction(code, hostToken, { action: "start_auction" });
    await placeBid({ code, participantToken: mi.participantToken });
    const soldSnap = await passCurrentLot({ code, participantToken: hostToken });
    const miBoughtEntry = soldSnap.squads.find(
      (s) => s.franchiseCode === "MI" && !s.isRetained
    )!;
    expect(miBoughtEntry).toBeTruthy();

    // 1. Live Open Trade in Chat (CSK offers retained player for 200L cash -> MI accepts!)
    const cskPurseBefore = soldSnap.members.find((m) => m.franchiseCode === "CSK")!.purseRemainingLakhs;
    const miPurseBefore = soldSnap.members.find((m) => m.franchiseCode === "MI")!.purseRemainingLakhs;

    const proposedLive = await proposeTrade({
      code,
      participantToken: hostToken,
      targetFranchise: null,
      offerPlayerIds: [cskRetained.playerId],
      offerCashLakhs: 0,
      requestPlayerIds: [],
      requestCashLakhs: 200,
      note: "Need extra purse!",
    });
    expect(proposedLive.trade.status).toBe("open");

    const afterAcceptLive = await respondToTrade({
      code,
      participantToken: mi.participantToken,
      tradeId: proposedLive.trade.id,
      decision: "accept",
    });
    expect(
      afterAcceptLive.squads.find((s) => s.playerId === cskRetained.playerId)?.franchiseCode
    ).toBe("MI");
    expect(afterAcceptLive.members.find((m) => m.franchiseCode === "CSK")?.purseRemainingLakhs).toBe(
      cskPurseBefore + 200
    );
    expect(afterAcceptLive.members.find((m) => m.franchiseCode === "MI")?.purseRemainingLakhs).toBe(
      miPurseBefore - 200
    );
    expect(afterAcceptLive.members.find((m) => m.franchiseCode === "CSK")?.tradeCardsUsed).toBe(1);
    expect(afterAcceptLive.members.find((m) => m.franchiseCode === "MI")?.tradeCardsUsed).toBe(1);

    // 2. Pause auction & verify MI can trade its bought player for another CSK retained player while paused
    await executeHostAction(code, hostToken, { action: "pause_auction" });
    const cskRetained2 = afterAcceptLive.squads.find(
      (s) => s.franchiseCode === "CSK" && s.isRetained
    )!;
    const proposedPaused = await proposeTrade({
      code,
      participantToken: mi.participantToken,
      targetFranchise: "CSK",
      offerPlayerIds: [miBoughtEntry.playerId],
      offerCashLakhs: 50,
      requestPlayerIds: [cskRetained2.playerId],
      requestCashLakhs: 0,
    });
    expect(proposedPaused.trade.status).toBe("open");

    const afterAcceptPaused = await respondToTrade({
      code,
      participantToken: hostToken,
      tradeId: proposedPaused.trade.id,
      decision: "accept",
    });
    expect(
      afterAcceptPaused.squads.find((s) => s.playerId === miBoughtEntry.playerId)?.franchiseCode
    ).toBe("CSK");
    expect(afterAcceptPaused.members.find((m) => m.franchiseCode === "CSK")?.tradeCardsUsed).toBe(2);
    expect(afterAcceptPaused.members.find((m) => m.franchiseCode === "MI")?.tradeCardsUsed).toBe(2);

    // 3. 3-minute auto-expiry test: unaccepted pinned trade returns player & consumes 0 trade cards
    vi.useFakeTimers({ toFake: ["Date"] });
    const now = Date.now();
    vi.setSystemTime(now);
    const expiringTrade = await proposeTrade({
      code,
      participantToken: hostToken,
      targetFranchise: null,
      offerPlayerIds: [miBoughtEntry.playerId],
      offerCashLakhs: 100,
      requestPlayerIds: [],
      requestCashLakhs: 400,
    });
    expect(expiringTrade.trade.status).toBe("open");

    // Advance 3m 05s -> trade expires cleanly back to CSK without consuming CSK's 3rd card
    vi.setSystemTime(now + 185_000);
    const afterExpiry = await getRoomSnapshot(code, hostToken);
    expect(afterExpiry.snapshot.trades[0].status).toBe("expired");
    expect(
      afterExpiry.snapshot.squads.find((s) => s.playerId === miBoughtEntry.playerId)?.franchiseCode
    ).toBe("CSK");
    expect(
      afterExpiry.snapshot.members.find((m) => m.franchiseCode === "CSK")?.tradeCardsUsed
    ).toBe(2);
    vi.useRealTimers();
  });

  it("escalates 6 simultaneous bids from 6 different franchises without dropping or duplicating", async () => {
    const created = await createRoom({
      roomName: "6-Way Concurrent Bid Room",
      hostDisplayName: "Owner1",
      hostFranchiseCode: "CSK",
      settings: {
        seasonPool: "ipl-2025-mega",
        startingPurseLakhs: 12000,
        minSquadSize: 15,
        maxSquadSize: 25,
        maxOverseas: 8,
        basePriceMode: "uniform_200l",
        bidIncrementMode: "fixed_25l",
        timerDurationSec: 15,
        auctionFormat: "marquee_first",
        enabledFranchises: ["CSK", "MI", "RCB", "KKR", "SRH", "RR"],
        roastLevel: "savage",
        tradeCardsPerTeam: 3,
      },
    });

    const code = created.snapshot.room.code;
    const tokens = [created.participantToken];
    for (const fc of ["MI", "RCB", "KKR", "SRH", "RR"] as const) {
      const joined = await joinOrUpdateMember({
        code,
        displayName: `Owner_${fc}`,
        role: "player",
        franchiseCode: fc,
      });
      tokens.push(joined.participantToken);
    }

    await executeHostAction(code, created.participantToken, {
      action: "start_auction",
    });

    // Fire 6 simultaneous bids at the exact same tick
    const results = await Promise.all(
      tokens.map((tok) => placeBid({ code, participantToken: tok }))
    );

    const amounts = results.map((r) => r.amountLakhs).sort((a, b) => a - b);
    expect(amounts).toEqual([200, 225, 250, 275, 300, 325]);

    const finalSnap = (await getRoomSnapshot(code, created.participantToken)).snapshot;
    expect(finalSnap.auction.currentBidLakhs).toBe(325);
    expect(finalSnap.bids).toHaveLength(6);
  });
});

afterEach(() => {
  vi.useRealTimers();
});
