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

export function getPlayerQualityRating(p: Player): number {
  const s = p.stats;
  const form = s.recentFormRating ?? 72;
  let roleScore = 65;

  if (p.role === "BAT" || p.role === "WK") {
    const avg = s.battingAvg ?? 24;
    const sr = s.strikeRate ?? 130;
    roleScore =
      45 +
      Math.min(28, avg * 0.65) +
      Math.min(25, Math.max(0, sr - 115) * 0.45);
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
    const batPart =
      45 +
      Math.min(24, avg * 0.6) +
      Math.min(22, Math.max(0, sr - 115) * 0.4);
    const bowlPart =
      45 + Math.min(20, wkts * 0.15) + Math.max(-8, (9.0 - econ) * 7);
    roleScore = (batPart + bowlPart) * 0.56;
  }

  return clamp(roleScore * 0.72 + form * 0.28, 35, 98);
}

function getCaptaincySuitability(p: Player): number {
  const quality = getPlayerQualityRating(p);
  const form = p.stats.recentFormRating ?? 72;
  const matchesExp = Math.min(18, (p.stats.matches ?? 25) * 0.12);
  const tierBonus =
    p.marqueeTier === "marquee" ? 7 : p.marqueeTier === "capped" ? 4 : 0;
  const roleBonus = p.role === "AR" || p.role === "WK" ? 5 : p.role === "BAT" ? 4 : 2;
  const domesticStability = p.isOverseas ? 0 : 2;
  const captainTagBonus = p.specialties.some((sp) =>
    /captain|leader/i.test(sp)
  )
    ? 6
    : 0;

  return clamp(
    quality * 0.52 +
      form * 0.22 +
      matchesExp +
      tierBonus +
      roleBonus +
      domesticStability +
      captainTagBonus,
    30,
    99
  );
}

function formatCaptainStatNote(p: Player): string {
  const q = getPlayerQualityRating(p);
  const parts: string[] = [`Rating ${q}/100`];
  if (p.stats.matches !== null) parts.push(`${p.stats.matches} IPL matches`);
  if (p.role === "BOWL" && p.stats.wickets !== null) {
    parts.push(`${p.stats.wickets} wkts`);
  } else if (p.stats.runs !== null) {
    parts.push(`${p.stats.runs} runs`);
  }
  if (p.stats.recentFormRating !== null) {
    parts.push(`Form ${p.stats.recentFormRating}/100`);
  }
  return parts.join(" • ");
}

export type DeterministicEvaluation = Omit<
  TeamEvaluation,
  "aiProvider" | "verdict" | "roast" | "roastLevel"
> & {
  aiContext: {
    playingXiPlayers: Array<{
      name: string;
      role: string;
      isOverseas: boolean;
      priceLakhs: number;
      isCaptain: boolean;
      isViceCaptain: boolean;
      rating: number;
    }>;
    impactPlayerDetails: {
      name: string;
      role: string;
      isOverseas: boolean;
      priceLakhs: number;
      rating: number;
    } | null;
    totalSquadCount: number;
    benchCount: number;
    purseRemainingLakhs: number;
    hasSubmittedXI: boolean;
  };
};

export function evaluateTeamsDeterministic(params: {
  members: RoomMember[];
  squads: SquadEntry[];
  submissions: PlayingXISubmission[];
  playersById: Map<string, Player>;
  settings: RoomSettings;
}): DeterministicEvaluation[] {
  const { members, squads, submissions, playersById, settings } = params;
  const owners = members.filter(
    (m) => m.role === "player" && m.franchiseCode && !m.isKicked
  );

  const rawEvaluations = owners.map((owner) => {
    const franchiseCode = owner.franchiseCode!;
    const teamSquadEntries = squads.filter((s) => s.memberId === owner.id);
    const teamPlayers = teamSquadEntries
      .map((entry) => ({
        entry,
        player: playersById.get(entry.playerId),
      }))
      .filter((x): x is { entry: SquadEntry; player: Player } =>
        Boolean(x.player)
      );

    const submission = submissions.find((s) => s.memberId === owner.id);

    // If a team hasn't submitted Playing XI yet, derive best 11 for baseline scoring
    const orderedByQuality = [...teamPlayers].sort(
      (a, b) =>
        getPlayerQualityRating(b.player) - getPlayerQualityRating(a.player)
    );

    const xiPlayers = submission
      ? submission.playerIds
          .map((id) => teamPlayers.find((tp) => tp.player.id === id))
          .filter((x): x is { entry: SquadEntry; player: Player } => Boolean(x))
      : orderedByQuality.slice(0, 11);

    const impactPlayerObj = submission
      ? teamPlayers.find((tp) => tp.player.id === submission.impactPlayerId) ??
        null
      : orderedByQuality[11] ?? null;

    const benchPlayers = teamPlayers.filter(
      (tp) =>
        !xiPlayers.some((xi) => xi.player.id === tp.player.id) &&
        tp.player.id !== impactPlayerObj?.player.id
    );

    // 1. Playing XI Batting Metrics
    const batters = xiPlayers.filter(
      (x) =>
        x.player.role === "BAT" ||
        x.player.role === "WK" ||
        x.player.role === "AR"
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
    const middleOrderScore = clamp(
      avgBatRating * 0.92 + Math.min(12, batters.length * 1.8)
    );
    const finishingScore = clamp(
      (finisherPlayers.length >= 2 ? 78 : 50 + finisherPlayers.length * 14) +
        (batters.some((b) => (b.player.stats.strikeRate ?? 0) >= 155) ? 10 : 0)
    );

    // 2. Playing XI Bowling Metrics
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
      bowlers.length >= 5
        ? 10
        : bowlers.length === 4
        ? 0
        : (bowlers.length - 4) * 14;

    const powerplayBowlingScore = clamp(
      58 +
        pacers.length * 7 +
        (avgBowlRating - 65) * 0.6 +
        bowlingCountFactor * 0.4
    );
    const deathBowlingScore = clamp(
      54 +
        deathBowlers.length * 13 +
        (avgBowlRating - 65) * 0.55 +
        bowlingCountFactor * 0.4
    );
    const spinAttackScore = clamp(
      48 +
        spinners.length * 14 +
        (spinners.some((s) => (s.player.stats.economy ?? 9) < 7.6) ? 10 : 0)
    );

    // 3. Playing XI Balance & Form
    const allRounders = xiPlayers.filter((x) => x.player.role === "AR");
    const keepers = xiPlayers.filter((x) => x.player.role === "WK");
    const overseasInXI = xiPlayers.filter((x) => x.player.isOverseas).length;

    const allRoundersScore = clamp(42 + allRounders.length * 16);
    const wicketkeepingScore = clamp(
      keepers.length >= 1
        ? 85 +
            Math.min(10, (keepers[0].player.stats.strikeRate ?? 130) - 130) *
              0.2
        : 25
    );
    const overseasBalanceScore = clamp(
      overseasInXI <= 4
        ? overseasInXI >= 3
          ? 92
          : 78
        : Math.max(25, 92 - (overseasInXI - 4) * 22)
    );

    const formValues = xiPlayers
      .map((x) => x.player.stats.recentFormRating)
      .filter((v): v is number => v !== null);
    const formScore = clamp(
      formValues.length > 0
        ? formValues.reduce((a, b) => a + b, 0) / formValues.length
        : 65
    );

    const battingScore = clamp(
      topOrderScore * 0.34 +
        middleOrderScore * 0.36 +
        finishingScore * 0.3 +
        (batters.length < 5 ? -14 : 0)
    );
    const bowlingScore = clamp(
      powerplayBowlingScore * 0.35 +
        deathBowlingScore * 0.38 +
        spinAttackScore * 0.27 +
        (specialistBowlers.length < 2 ? -12 : 0)
    );

    const xiRoleCounts = {
      BAT: xiPlayers.filter((x) => x.player.role === "BAT").length,
      WK: keepers.length,
      AR: allRounders.length,
      BOWL: specialistBowlers.length,
    };
    const playingXiScore = clamp(
      battingScore * 0.36 +
        bowlingScore * 0.36 +
        (allRoundersScore * 0.35 +
          wicketkeepingScore * 0.35 +
          overseasBalanceScore * 0.3) *
          0.16 +
        formScore * 0.12 -
        (xiPlayers.length < 11 ? 20 : 0),
      20,
      98
    );
    const playingXiSummary = `${xiPlayers.length}/11 locked (${xiRoleCounts.BAT} BAT • ${xiRoleCounts.WK} WK • ${xiRoleCounts.AR} AR • ${xiRoleCounts.BOWL} BOWL • ${overseasInXI} OS)`;

    // 4. Impact Player Tactical Analysis
    let impactPlayerScore = 30;
    let impactVerdict = "No Impact Player selected — bench flexibility unused.";
    let bestImpactChoice = "No Impact Player selected";

    if (impactPlayerObj) {
      const imp = impactPlayerObj.player;
      const impQuality = getPlayerQualityRating(imp);
      const impForm = imp.stats.recentFormRating ?? 72;
      const overseasRuleClash = imp.isOverseas && overseasInXI >= 4;

      let fitDelta = 0;
      const fitNotes: string[] = [];

      if (overseasRuleClash) {
        fitDelta -= 26;
        fitNotes.push(
          `Rule clash: XI already starts ${overseasInXI} overseas players, so overseas sub ${imp.name} cannot enter`
        );
      } else {
        if (bowlers.length < 5 && (imp.role === "BOWL" || imp.role === "AR")) {
          fitDelta += 12;
          fitNotes.push(`supplies the crucial ${bowlers.length + 1}th bowling option`);
        } else if (batters.length < 6 && (imp.role === "BAT" || imp.role === "WK" || imp.role === "AR")) {
          fitDelta += 10;
          fitNotes.push("adds extra batting depth");
        } else if (imp.role === "AR") {
          fitDelta += 9;
          fitNotes.push("brings two-way sub flexibility");
        } else {
          fitDelta += 5;
          fitNotes.push(`adds specialist ${imp.role} firepower`);
        }
        if (!imp.isOverseas) {
          fitDelta += 3;
        }
      }

      impactPlayerScore = clamp(
        impQuality * 0.65 + impForm * 0.25 + fitDelta,
        20,
        98
      );
      impactVerdict = `${imp.name} (${imp.role}${imp.isOverseas ? ", OS" : ", Domestic"}, Rating ${impQuality}/100) — ${fitNotes.join("; ")}.`;
      bestImpactChoice = `${imp.name} (${imp.role}) — Score ${impactPlayerScore}/100`;
    }

    // 5. Overall Squad Depth & Auction Value Analysis (XI + Impact + Bench)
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

    const benchAvgQuality =
      benchPlayers.length > 0
        ? benchPlayers.reduce(
            (sum, bp) => sum + getPlayerQualityRating(bp.player),
            0
          ) / benchPlayers.length
        : 52;
    const benchStrengthScore = clamp(
      34 +
        Math.min(36, benchPlayers.length * 5) +
        (benchAvgQuality - 60) * 0.45 +
        (impactPlayerObj ? 10 : 0)
    );

    const squadRoleCoverage = [
      teamPlayers.some((tp) => tp.player.role === "WK"),
      teamPlayers.filter((tp) => tp.player.role === "BOWL").length >= 4,
      teamPlayers.filter((tp) => tp.player.role === "BAT").length >= 4,
      teamPlayers.filter((tp) => tp.player.role === "AR").length >= 2,
    ].filter(Boolean).length;

    const completenessPenalty =
      teamPlayers.length < settings.minSquadSize
        ? Math.min(20, (settings.minSquadSize - teamPlayers.length) * 2.5)
        : 0;

    const overallSquadScore = clamp(
      benchStrengthScore * 0.42 +
        auctionValueScore * 0.34 +
        (55 + squadRoleCoverage * 10) * 0.24 -
        completenessPenalty * 0.6,
      20,
      98
    );

    const overallSquadVerdict = `${teamPlayers.length} total players (${benchPlayers.length} on bench, ${formatCurrencyLakhs(owner.purseRemainingLakhs)} purse left) — ${squadRoleCoverage}/4 core department backups covered.`;

    const balanceScore = clamp(
      allRoundersScore * 0.24 +
        wicketkeepingScore * 0.22 +
        overseasBalanceScore * 0.22 +
        benchStrengthScore * 0.16 +
        auctionValueScore * 0.16 +
        (xiPlayers.length < 11 ? -20 : 0)
    );

    const overallScore = clamp(
      playingXiScore * 0.55 +
        impactPlayerScore * 0.15 +
        overallSquadScore * 0.3 -
        completenessPenalty * 0.4,
      20,
      98
    );

    // 6. Captaincy Evaluation & AI Captain Recommendation
    const captainPool = xiPlayers.length > 0 ? xiPlayers : teamPlayers;
    const rankedCaptains = [...captainPool]
      .map((tp) => ({
        tp,
        capScore: getCaptaincySuitability(tp.player),
      }))
      .sort((a, b) => b.capScore - a.capScore);

    const bestCap = rankedCaptains[0] ?? null;
    const recommendedCaptain = bestCap
      ? {
          playerId: bestCap.tp.player.id,
          playerName: bestCap.tp.player.name,
          role: bestCap.tp.player.role,
          reason: formatCaptainStatNote(bestCap.tp.player),
        }
      : null;

    const chosenCapEntry = submission
      ? teamPlayers.find((tp) => tp.player.id === submission.captainId) ?? null
      : null;
    const chosenVcEntry = submission
      ? teamPlayers.find((tp) => tp.player.id === submission.viceCaptainId) ??
        null
      : null;

    const selectedCaptain = chosenCapEntry
      ? {
          playerId: chosenCapEntry.player.id,
          playerName: chosenCapEntry.player.name,
        }
      : null;
    const selectedViceCaptain = chosenVcEntry
      ? {
          playerId: chosenVcEntry.player.id,
          playerName: chosenVcEntry.player.name,
        }
      : null;

    let captainVerdict = "No Playing XI locked yet.";
    if (recommendedCaptain && chosenCapEntry) {
      if (chosenCapEntry.player.id === recommendedCaptain.playerId) {
        captainVerdict = `Strong call naming ${chosenCapEntry.player.name} captain — matches the AI's top leadership pick (${recommendedCaptain.reason}).`;
      } else {
        const chosenScore = getCaptaincySuitability(chosenCapEntry.player);
        captainVerdict = `You picked ${chosenCapEntry.player.name} (Leadership ${chosenScore}/100), whereas the AI recommends ${recommendedCaptain.playerName} (${recommendedCaptain.role}, ${recommendedCaptain.reason}) to lead this Playing XI + squad.`;
      }
    } else if (recommendedCaptain) {
      captainVerdict = `AI recommends ${recommendedCaptain.playerName} (${recommendedCaptain.role}) as Captain based on XI & squad stats (${recommendedCaptain.reason}).`;
    }

    // 7. Strengths & Weaknesses
    const strengths: string[] = [];
    const weaknesses: string[] = [];

    if (topOrderScore >= 80) strengths.push("Explosive top-order firepower");
    if (finishingScore >= 80)
      strengths.push("Dangerous death-overs finishing unit");
    if (deathBowlingScore >= 80) strengths.push("Sharp death-bowling control");
    if (spinAttackScore >= 78) strengths.push("Wicket-taking spin depth");
    if (allRoundersScore >= 78) strengths.push("Deep all-rounder flexibility");
    if (impactPlayerScore >= 80)
      strengths.push("High-value Impact Player tactical fit");
    if (overallSquadScore >= 80)
      strengths.push("Deep overall squad & bench reserves");
    if (strengths.length === 0)
      strengths.push("Balanced purse management across sets");

    if (keepers.length === 0)
      weaknesses.push("No specialist wicketkeeper in the Playing XI");
    if (bowlers.length < 5)
      weaknesses.push(
        `Only ${bowlers.length} bowling options in XI — vulnerable 5th bowler`
      );
    if (impactPlayerObj && impactPlayerObj.player.isOverseas && overseasInXI >= 4)
      weaknesses.push(
        `Overseas Impact clash (${impactPlayerObj.player.name} blocked by 4 OS in XI)`
      );
    if (deathBowlingScore < 68)
      weaknesses.push("Thin death-overs bowling defense");
    if (spinAttackScore < 65)
      weaknesses.push("Underpowered spin attack for middle overs");
    if (teamPlayers.length < settings.minSquadSize) {
      weaknesses.push(
        `Short squad (${teamPlayers.length}/${settings.minSquadSize} minimum players)`
      );
    }
    if (weaknesses.length === 0)
      weaknesses.push("Minor reliance on top-order consistency");

    const biggestWeakness = weaknesses[0];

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
      playingXiScore,
      impactPlayerScore,
      overallSquadScore,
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
      selectedCaptain,
      selectedViceCaptain,
      recommendedCaptain,
      playingXiSummary,
      impactVerdict,
      overallSquadVerdict,
      captainVerdict,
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
      aiContext: {
        playingXiPlayers: xiPlayers.map((x) => ({
          name: x.player.name,
          role: x.player.role,
          isOverseas: x.player.isOverseas,
          priceLakhs: x.entry.purchasePriceLakhs,
          isCaptain: submission?.captainId === x.player.id,
          isViceCaptain: submission?.viceCaptainId === x.player.id,
          rating: getPlayerQualityRating(x.player),
        })),
        impactPlayerDetails: impactPlayerObj
          ? {
              name: impactPlayerObj.player.name,
              role: impactPlayerObj.player.role,
              isOverseas: impactPlayerObj.player.isOverseas,
              priceLakhs: impactPlayerObj.entry.purchasePriceLakhs,
              rating: getPlayerQualityRating(impactPlayerObj.player),
            }
          : null,
        totalSquadCount: teamPlayers.length,
        benchCount: benchPlayers.length,
        purseRemainingLakhs: owner.purseRemainingLakhs,
        hasSubmittedXI: Boolean(submission),
      },
    };
  });

  rawEvaluations.sort((a, b) => b.overallScore - a.overallScore);
  return rawEvaluations.map((ev, index) => ({
    ...ev,
    rank: index + 1,
  }));
}
