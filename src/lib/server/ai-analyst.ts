import type { RoastLevel, TeamEvaluation } from "@/types/auction";
import type { DeterministicEvaluation } from "@/lib/server/scoring-engine";
import { formatCurrencyLakhs } from "@/lib/format";

function stripAiContext(ev: DeterministicEvaluation): Omit<
  TeamEvaluation,
  "aiProvider" | "verdict" | "roast" | "roastLevel"
> {
  const { aiContext: _ignored, ...rest } = ev;
  void _ignored;
  return rest;
}

function buildFallbackCommentary(
  ev: DeterministicEvaluation,
  roastLevel: RoastLevel,
  totalTeams: number
): { verdict: string; captainVerdict: string; roast: string } {
  const rankTag =
    ev.rank === 1
      ? "Title Favorites"
      : ev.rank <= Math.ceil(totalTeams / 2)
      ? "Playoff Contenders"
      : "Wooden Spoon Watch";

  const verdict = `${rankTag} (#${ev.rank}/${totalTeams}) — ${ev.franchiseCode} scored ${ev.overallScore}/100 (Playing XI ${ev.playingXiScore}, Impact ${ev.impactPlayerScore}, Overall Squad ${ev.overallSquadScore}). ${ev.impactVerdict} ${ev.overallSquadVerdict}`;

  const captainVerdict = ev.captainVerdict;

  const overpaidSnippet = ev.mostOverpriced
    ? `Paying ${formatCurrencyLakhs(ev.mostOverpriced.priceLakhs)} for ${ev.mostOverpriced.playerName}`
    : `Spending heavy on a thin roster`;

  const bargainSnippet = ev.bestBargain
    ? `${ev.bestBargain.playerName} at ${formatCurrencyLakhs(ev.bestBargain.priceLakhs)} kept the lights on`
    : `At least the calculator didn't crash`;

  if (roastLevel === "friendly") {
    return {
      verdict,
      captainVerdict,
      roast:
        ev.rank === 1
          ? `Clean auction room discipline from ${ev.franchiseCode}! ${bargainSnippet}, and your Playing XI + Impact Player combo actually looks ready for the playoffs.`
          : `Solid heart from ${ev.franchiseCode}, though ${ev.biggestWeakness.toLowerCase()} might make tight chases stressful. Still, ${bargainSnippet}!`,
    };
  }

  if (roastLevel === "no_mercy") {
    return {
      verdict,
      captainVerdict,
      roast:
        ev.rank === 1
          ? `Congrats to ${ev.ownerName} on somehow dragging ${ev.franchiseCode} to #1 despite clearly blacking out in the auction room. ${overpaidSnippet} was highway robbery in broad daylight, and with ${ev.biggestWeakness.toLowerCase()}, even a blindfolded tailender could sniff out a choke job here.`
          : `${overpaidSnippet} wasn't an auction strategy — it was ${ev.ownerName} lighting Monopoly money on fire while everybody else laughed. Between ${ev.biggestWeakness.toLowerCase()} and a bench held together by duct tape, ${ev.franchiseCode}'s entire XI + Impact sub looks like a live tribute to the wooden spoon.`,
    };
  }

  // Default: savage
  return {
    verdict,
    captainVerdict,
    roast:
      ev.rank === 1
        ? `${ev.franchiseCode} (${ev.ownerName}) topped the table, even after ${overpaidSnippet} nearly gave the team accountant a stroke. Patch up ${ev.biggestWeakness.toLowerCase()} before someone exposes this paper tiger.`
        : `${ev.ownerName} drafted ${ev.franchiseCode} like cricket only requires vibes and bad math — ${overpaidSnippet}, and now ${ev.biggestWeakness.toLowerCase()}. ${bargainSnippet}, which is literally the only reason this franchise isn't banned from the playoffs.`,
  };
}

function getRoastInstructions(roastLevel: RoastLevel): {
  toneGuide: string;
  temperature: number;
} {
  if (roastLevel === "friendly") {
    return {
      toneGuide:
        "FRIENDLY: Warm, cheeky banter and light-hearted teasing about auction steals and minor gaps.",
      temperature: 0.7,
    };
  }
  if (roastLevel === "no_mercy") {
    return {
      toneGuide:
        "NO_MERCY: Full scorched-earth roast-battle comedy. Be relentless, brutal, and mercilessly sarcastic—tear apart terrible auction bids, panicked overpays, clown-car Playing XI selections, wasted Impact subs, atrocious purse management, and wooden-spoon delusion with mic-drop punchlines. Mock the owner's auction decisions without mercy (staying focused on cricket/auction incompetence rather than slurs or hate speech).",
      temperature: 0.92,
    };
  }
  return {
    toneGuide:
      "SAVAGE: Unfiltered, razor-sharp locker-room trash talk. Go hard with biting sarcasm and zero sugarcoating—mock overpriced flops, brain-fade captaincy picks, glaring XI holes, and busted purse discipline (focusing squarely on cricket and auction decisions, never slurs or hate speech).",
    temperature: 0.85,
  };
}

export async function generateAICommentary(
  evaluations: DeterministicEvaluation[],
  roastLevel: RoastLevel
): Promise<TeamEvaluation[]> {
  const provider = (process.env.AI_PROVIDER ?? "groq").toLowerCase();
  const groqKey = process.env.GROQ_API_KEY;
  const groqModel = process.env.GROQ_MODEL ?? "openai/gpt-oss-120b";

  if (provider === "groq" && groqKey && evaluations.length > 0) {
    try {
      const summaryPayload = evaluations.map((ev) => ({
        franchise: ev.franchiseCode,
        owner: ev.ownerName,
        rank: ev.rank,
        overallScore: ev.overallScore,
        playingXiScore: ev.playingXiScore,
        impactPlayerScore: ev.impactPlayerScore,
        overallSquadScore: ev.overallSquadScore,
        battingScore: ev.battingScore,
        bowlingScore: ev.bowlingScore,
        balanceScore: ev.balanceScore,
        formScore: ev.formScore,
        playingXI: ev.aiContext.playingXiPlayers,
        impactPlayer: ev.aiContext.impactPlayerDetails,
        impactVerdict: ev.impactVerdict,
        overallSquadSummary: ev.overallSquadVerdict,
        totalSquadCount: ev.aiContext.totalSquadCount,
        benchCount: ev.aiContext.benchCount,
        purseRemainingLakhs: ev.aiContext.purseRemainingLakhs,
        selectedCaptain: ev.selectedCaptain,
        selectedViceCaptain: ev.selectedViceCaptain,
        aiRecommendedCaptain: ev.recommendedCaptain,
        bestBargain: ev.bestBargain,
        mostOverpriced: ev.mostOverpriced,
        biggestWeakness: ev.biggestWeakness,
        strengths: ev.strengths,
        weaknesses: ev.weaknesses,
      }));

      const { toneGuide, temperature } = getRoastInstructions(roastLevel);

      const prompt = `You are an entertaining, razor-sharp IPL cricket analyst and roast-battle comic.
Roast level: ${roastLevel.toUpperCase()} — ${toneGuide}
Evaluate each team across ALL THREE layers: (1) Playing XI, (2) Impact Player fit, and (3) Overall Squad depth & purse — AND deliver a clear Captain verdict explaining whether the owner's selected captain fits or why the AI's recommended captain (aiRecommendedCaptain) should lead this squad.

Rules:
1. NEVER change any numerical scores or rankings.
2. NEVER invent statistics, match results, or players not present in the input JSON.
3. Aim all trash talk squarely at cricket decisions, Playing XI balance, Impact Player fit, captaincy blunders, terrible auction bids, purse mismanagement, and squad depth — never use slurs, hate speech, or personal attacks unrelated to the auction.
4. Return ONLY valid JSON: {"reports": [{"franchise": string, "verdict": string, "captainVerdict": string, "roast": string}]}
   - "verdict": 3 crisp sentences reviewing Playing XI, Impact Player tactical fit, and Overall Squad depth.
   - "captainVerdict": 1-2 crisp sentences reviewing selectedCaptain vs aiRecommendedCaptain and why that player should captain the team based on the supplied Playing XI & squad stats.
   - "roast": 2-3 punchy, hard-hitting sentences matching the roast level.

Data:
${JSON.stringify(summaryPayload)}`;

      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${groqKey}`,
        },
        body: JSON.stringify({
          model: groqModel,
          temperature,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                'Respond strictly with JSON object {"reports": [{"franchise": string, "verdict": string, "captainVerdict": string, "roast": string}]}.',
            },
            { role: "user", content: prompt },
          ],
        }),
        signal: AbortSignal.timeout(14000),
      });

      if (res.ok) {
        const json = await res.json();
        const rawText = json?.choices?.[0]?.message?.content;
        if (rawText) {
          const parsed = JSON.parse(rawText) as {
            reports?: Array<{
              franchise: string;
              verdict: string;
              captainVerdict?: string;
              roast: string;
            }>;
          };
          const map = new Map(
            (parsed.reports ?? []).map((r) => [r.franchise.toUpperCase(), r])
          );

          return evaluations.map((ev) => {
            const ai = map.get(ev.franchiseCode.toUpperCase());
            const fallback = buildFallbackCommentary(ev, roastLevel, evaluations.length);
            const cleanEv = stripAiContext(ev);
            return {
              ...cleanEv,
              captainVerdict: ai?.captainVerdict || fallback.captainVerdict,
              aiProvider: ai ? `groq:${groqModel}` : "deterministic-analyst",
              verdict: ai?.verdict || fallback.verdict,
              roast: ai?.roast || fallback.roast,
              roastLevel,
            };
          });
        }
      }
    } catch (err) {
      console.warn("[AI Analyst fallback triggered]", err);
    }
  }

  return evaluations.map((ev) => {
    const fallback = buildFallbackCommentary(ev, roastLevel, evaluations.length);
    const cleanEv = stripAiContext(ev);
    return {
      ...cleanEv,
      captainVerdict: fallback.captainVerdict,
      aiProvider: "deterministic-analyst",
      verdict: fallback.verdict,
      roast: fallback.roast,
      roastLevel,
    };
  });
}
