import type {
  Player,
  PlayingXISubmission,
  RoomMember,
  RoomSettings,
  SquadEntry,
  TeamEvaluation,
} from "@/types/auction";
import { formatCurrencyLakhs } from "@/lib/format";

function clamp(n: number, min = 15, max = 99): number {
  return Math.max(min, Math.min(max, Math.round(n)));
}

function getPlayerQualityRating(p: Player): number {
  const s = p.stats;
  const form = s.recentFormRating ?? 72;
  let roleScore = 65;

  if (p.role === "BAT" || p.role === "WK") {
    const avg = s.battingAvg ?? 24;
    const sr = s.strikeRate ?? 130;
    roleScore = 45 + Math.min(28, avg * 0.65) + Math.min(25, Math.max(0, sr - 115) * 0.45);
    if (p.role === "WK") roleScore += 3;
  } else if (p.role === "BOWL") {
    const wkts = s.wickets ?? 15;
    const econ = s.economy ?? 8.8;
    const bAvg = s.bowlingAvg ?? 30;
    roleScore =
      50 +
      Math.min(18, wkts * 0.14) +
      Math.max(-10, (9.2 - econ) * 8) +
      Math.max(-8, (32 - bAvg) * 0.9);
  } else {
    // All-rounder
    const avg = s.battingAvg ?? 22;
    const sr = s.strikeRate ?? 132;
    const wkts = s.wickets ?? 15;
    const econ = s.economy ?? 8.5;
    const batPart = 45 + Math.min(24, avg * 0.6) + Math.min(22, Math.max(0, sr - 115) * 0.4);
    const bowlPart = 45 + Math.min(20, wkts * 0.15) + Math.max(-8, (9.0 - econ) * 7);
    roleScore = (batPart + bowlPart) * 0.56;
  }

  return clamp(roleScore * 0.72 + form * 0.28, 35, 98);
}

export function evaluateTeamsDeterministic(params: {
  members: RoomMember[];
  squads: SquadEntry[];
  submissions: PlayingXISubmission[];
  playersById: Map<string, Player>;
  settings: RoomSettings;
}): Omit<TeamEvaluation, "aiProvider" | "verdict" | "roast" | "roastLevel">[] {
  const { members, squads, submissions, playersById, settings } = params;
  const owners = members.filter((m) => m.role === "player" && m.franchiseCode && !m.isKicked);

  const rawEvaluations = owners.map((owner) => {
    const franchiseCode = owner.franchiseCode!;
    const teamSquadEntries = squads.filter((s) => s.memberId === owner.id);
    const teamPlayers = teamSquadEntries
      .map((entry) => ({
        entry,
        player: playersById.get(entry.playerId),
      }))
      .filter((x): x is { entry: SquadEntry; player: Player } => Boolean(x.player));

    const submission = submissions.find((s) => s.memberId === owner.id);

    // If a team hasn't submitted Playing XI yet, auto-derive best 11 for preview/partial scoring
    const orderedByQuality = [...teamPlayers].sort(
      (a, b) => getPlayerQualityRating(b.player) - getPlayerQualityRating(a.player)
    );

    const xiPlayers = submission
      ? submission.playerIds
          .map((id) => teamPlayers.find((tp) => tp.player.id === id))
          .filter((x): x is { entry: SquadEntry; player: Player } => Boolean(x))
      : orderedByQuality.slice(0, 11);

    const impactPlayerObj = submission
      ? teamPlayers.find((tp) => tp.player.id === submission.impactPlayerId)
      : orderedByQuality[11];

    const benchPlayers = teamPlayers.filter(
      (tp) =>
        !xiPlayers.some((xi) => xi.player.id === tp.player.id) &&
        tp.player.id !== impactPlayerObj?.player.id
    );

    // Batting Metrics
    const batters = xiPlayers.filter(
      (x) => x.player.role === "BAT" || x.player.role === "WK" || x.player.role === "AR"
    );
    const topOrderPlayers = batters.filter((x) =>
      x.player.specialties.some((s) => /opener|top|anchor|powerplay/i.test(s))
    );
    const finisherPlayers = batters.filter((x) =>
      x.player.specialties.some((s) => /finisher|death|six|cameo/i.test(s))
    );

    const avgBatRating =
      batters.length > 0
        ? batters.reduce((acc, x) => acc + getPlayerQualityRating(x.player), 0) /
          batters.length
        : 32;

    const topOrderScore = clamp(
      (topOrderPlayers.length >= 2 ? 72 : 52 + topOrderPlayers.length * 10) +
        (avgBatRating - 68) * 0.65
    );
    const middleOrderScore = clamp(avgBatRating * 0.92 + Math.min(12, batters.length * 1.8));
    const finishingScore = clamp(
      (finisherPlayers.length >= 2 ? 78 : 50 + finisherPlayers.length * 14) +
        (batters.some((b) => (b.player.stats.strikeRate ?? 0) >= 155) ? 10 : 0)
    );

    // Bowling Metrics
    const bowlers = xiPlayers.filter(
      (x) => x.player.role === "BOWL" || x.player.role === "AR"
    );
    const specialistBowlers = xiPlayers.filter((x) => x.player.role === "BOWL");
    const spinners = bowlers.filter((x) =>
      /spin|legbreak|offbreak|orthodox|googly/i.test(x.player.bowlingStyle)
    );
    const pacers = bowlers.filter((x) =>
      /fast|medium|sling/i.test(x.player.bowlingStyle)
    );
    const deathBowlers = bowlers.filter((x) =>
      x.player.specialties.some((s) => /death|yorker/i.test(s))
    );

    const avgBowlRating =
      bowlers.length > 0
        ? bowlers.reduce((acc, x) => acc + getPlayerQualityRating(x.player), 0) /
          bowlers.length
        : 30;

    const bowlingCountFactor =
      bowlers.length >= 5 ? 10 : bowlers.length === 4 ? 0 : (bowlers.length - 4) * 14;

    const powerplayBowlingScore = clamp(
      58 + pacers.length * 7 + (avgBowlRating - 65) * 0.6 + bowlingCountFactor * 0.4
    );
    const deathBowlingScore = clamp(
      54 + deathBowlers.length * 13 + (avgBowlRating - 65) * 0.55 + bowlingCountFactor * 0.4
    );
    const spinAttackScore = clamp(
      48 + spinners.length * 14 + (spinners.some((s) => (s.player.stats.economy ?? 9) < 7.6) ? 10 : 0)
    );

    // Balance & Specialism Metrics
    const allRounders = xiPlayers.filter((x) => x.player.role === "AR");
    const keepers = xiPlayers.filter((x) => x.player.role === "WK");
    const overseasInXI = xiPlayers.filter((x) => x.player.isOverseas).length;

    const allRoundersScore = clamp(42 + allRounders.length * 16);
    const wicketkeepingScore = clamp(keepers.length >= 1 ? 85 + Math.min(10, (keepers[0].player.stats.strikeRate ?? 130) - 130) * 0.2 : 25);
    const overseasBalanceScore = clamp(
      overseasInXI <= 4
        ? overseasInXI >= 3
          ? 92
          : 78
        : Math.max(25, 92 - (overseasInXI - 4) * 22)
    );
    const benchStrengthScore = clamp(
      40 + Math.min(45, benchPlayers.length * 8) + (impactPlayerObj ? 12 : 0)
    );

    // Form & Auction Value
    const formValues = xiPlayers
      .map((x) => x.player.stats.recentFormRating)
      .filter((v): v is number => v !== null);
    const formScore = clamp(
      formValues.length > 0
        ? formValues.reduce((a, b) => a + b, 0) / formValues.length
        : 65
    );

    // Value Ratio = quality vs price paid
    const valueItems = teamPlayers.map((tp) => {
      const quality = getPlayerQualityRating(tp.player);
      const expectedFairPrice = Math.max(40, (quality - 48) * 22);
      const diff = expectedFairPrice - tp.entry.purchasePriceLakhs;
      return { tp, quality, expectedFairPrice, diff };
    });

    const sortedByBargain = [...valueItems].sort((a, b) => b.diff - a.diff);
    const sortedByOverpriced = [...valueItems].sort((a, b) => a.diff - b.diff);

    const bestBargainItem = sortedByBargain[0] ?? null;
    const mostOverpricedItem =
      sortedByOverpriced[0] && sortedByOverpriced[0].diff < -100
        ? sortedByOverpriced[0]
        : sortedByOverpriced[0] ?? null;

    const auctionValueScore = clamp(
      teamPlayers.length === 0
        ? 25
        : 72 +
            Math.max(
              -22,
              Math.min(
                22,
                valueItems.reduce((a, b) => a + b.diff, 0) /
                  (teamPlayers.length * 40)
              )
            )
    );

    // Aggregate core 4 pillars
    const battingScore = clamp(
      topOrderScore * 0.34 + middleOrderScore * 0.36 + finishingScore * 0.3 +
        (batters.length < 5 ? -14 : 0)
    );
    const bowlingScore = clamp(
      powerplayBowlingScore * 0.35 +
        deathBowlingScore * 0.38 +
        spinAttackScore * 0.27 +
        (specialistBowlers.length < 2 ? -12 : 0)
    );
    const balanceScore = clamp(
      allRoundersScore * 0.24 +
        wicketkeepingScore * 0.22 +
        overseasBalanceScore * 0.22 +
        benchStrengthScore * 0.16 +
        auctionValueScore * 0.16 +
        (xiPlayers.length < 11 ? -20 : 0)
    );

    // Completeness penalty if squad below minSquadSize
    const completenessPenalty =
      teamPlayers.length < settings.minSquadSize
        ? Math.min(20, (settings.minSquadSize - teamPlayers.length) * 2.5)
        : 0;

    const overallScore = clamp(
      battingScore * 0.31 +
        bowlingScore * 0.31 +
        balanceScore * 0.24 +
        formScore * 0.14 -
        completenessPenalty,
      20,
      98
    );

    const strengths: string[] = [];
    const weaknesses: string[] = [];

    if (topOrderScore >= 80) strengths.push("Explosive top-order firepower");
    if (finishingScore >= 80) strengths.push("Dangerous death-overs finishing unit");
    if (deathBowlingScore >= 80) strengths.push("Sharp death-bowling control");
    if (spinAttackScore >= 78) strengths.push("Wicket-taking spin depth");
    if (allRoundersScore >= 78) strengths.push("Deep all-rounder flexibility");
    if (benchStrengthScore >= 78) strengths.push("Strong bench & Impact Player options");
    if (strengths.length === 0) strengths.push("Balanced purse management across sets");

    if (keepers.length === 0) weaknesses.push("No specialist wicketkeeper in the Playing XI");
    if (bowlers.length < 5) weaknesses.push(`Only ${bowlers.length} bowling options in XI — vulnerable 5th bowler`);
    if (deathBowlingScore < 68) weaknesses.push("Thin death-overs bowling defense");
    if (spinAttackScore < 65) weaknesses.push("Underpowered spin attack for middle overs");
    if (teamPlayers.length < settings.minSquadSize) {
      weaknesses.push(
        `Short squad (${teamPlayers.length}/${settings.minSquadSize} minimum players)`
      );
    }
    if (weaknesses.length === 0) weaknesses.push("Minor reliance on top-order consistency");

    const biggestWeakness = weaknesses[0];
    const bestImpactChoice = impactPlayerObj
      ? `${impactPlayerObj.player.name} (${impactPlayerObj.player.role}) — adds tactical flexibility off the bench`
      : "No Impact Player selected";

    return {
      memberId: owner.id,
      franchiseCode,
      ownerName: owner.displayName,
      rank: 0,
      overallScore,
      battingScore,
      bowlingScore,
      balanceScore,
      formScore,
      subScores: {
        topOrder: topOrderScore,
        middleOrder: middleOrderScore,
        finishing: finishingScore,
        powerplayBowling: powerplayBowlingScore,
        deathBowling: deathBowlingScore,
        spinAttack: spinAttackScore,
        allRounders: allRoundersScore,
        wicketkeeping: wicketkeepingScore,
        overseasBalance: overseasBalanceScore,
        benchStrength: benchStrengthScore,
        auctionValue: auctionValueScore,
      },
      bestBargain: bestBargainItem
        ? {
            playerId: bestBargainItem.tp.player.id,
            playerName: bestBargainItem.tp.player.name,
            priceLakhs: bestBargainItem.tp.entry.purchasePriceLakhs,
            note: `Signed for ${formatCurrencyLakhs(bestBargainItem.tp.entry.purchasePriceLakhs)} (Rating ${bestBargainItem.quality}/100)`,
          }
        : null,
      mostOverpriced: mostOverpricedItem
        ? {
            playerId: mostOverpricedItem.tp.player.id,
            playerName: mostOverpricedItem.tp.player.name,
            priceLakhs: mostOverpricedItem.tp.entry.purchasePriceLakhs,
            note: `Paid ${formatCurrencyLakhs(mostOverpricedItem.tp.entry.purchasePriceLakhs)} vs estimated fair value ${formatCurrencyLakhs(Math.round(mostOverpricedItem.expectedFairPrice))}`,
          }
        : null,
      biggestWeakness,
      bestImpactChoice,
      strengths,
      weaknesses,
    };
  });

  rawEvaluations.sort((a, b) => b.overallScore - a.overallScore);
  return rawEvaluations.map((ev, index) => ({
    ...ev,
    rank: index + 1,
  }));
}
