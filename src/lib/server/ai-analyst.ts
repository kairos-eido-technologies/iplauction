import type { RoastLevel, TeamEvaluation } from "@/types/auction";
import { formatCurrencyLakhs } from "@/lib/format";

type DeterministicTeamEval = Omit<
  TeamEvaluation,
  "aiProvider" | "verdict" | "roast" | "roastLevel"
>;

function buildFallbackCommentary(
  ev: DeterministicTeamEval,
  roastLevel: RoastLevel,
  totalTeams: number
): { verdict: string; roast: string } {
  const rankTag =
    ev.rank === 1
      ? "Title Favorites"
      : ev.rank <= Math.ceil(totalTeams / 2)
      ? "Playoff Contenders"
      : "Wooden Spoon Watch";

  const verdict = `${rankTag} (#${ev.rank}/${totalTeams}) — ${ev.franchiseCode} posted ${ev.overallScore}/100 overall (Bat ${ev.battingScore}, Bowl ${ev.bowlingScore}, Balance ${ev.balanceScore}). ${ev.strengths[0]}. Primary concern: ${ev.biggestWeakness}.`;

  const overpaidSnippet = ev.mostOverpriced
    ? `Paying ${formatCurrencyLakhs(ev.mostOverpriced.priceLakhs)} for ${ev.mostOverpriced.playerName}`
    : `Spending heavy on a thin roster`;

  const bargainSnippet = ev.bestBargain
    ? `${ev.bestBargain.playerName} at ${formatCurrencyLakhs(ev.bestBargain.priceLakhs)} kept the lights on`
    : `At least the calculator didn't crash`;

  if (roastLevel === "friendly") {
    return {
      verdict,
      roast:
        ev.rank === 1
          ? `Clean auction room discipline from ${ev.franchiseCode}! ${bargainSnippet}, and your Playing XI actually looks like it wants to win a trophy.`
          : `Solid heart from ${ev.franchiseCode}, though ${ev.biggestWeakness.toLowerCase()} might make tight chases stressful. Still, ${bargainSnippet}!`,
    };
  }

  if (roastLevel === "no_mercy") {
    return {
      verdict,
      roast:
        ev.rank === 1
          ? `Even at #1, ${ev.franchiseCode} shouldn't print championship banners yet — ${ev.biggestWeakness.toLowerCase()} is still lurking, and ${overpaidSnippet} nearly needed an audit.`
          : `${overpaidSnippet} wasn't a bid, it was a charity donation. With ${ev.biggestWeakness.toLowerCase()}, ${ev.franchiseCode}'s auction strategy looked like someone hit BID with their eyes closed during the powerplay.`,
    };
  }

  // Default: savage
  return {
    verdict,
    roast:
      ev.rank === 1
        ? `${ev.franchiseCode} ran the table at #1, though ${overpaidSnippet} made your purse sweat. Fix ${ev.biggestWeakness.toLowerCase()} and nobody touches this XI.`
        : `${ev.franchiseCode} drafted like cricket doesn't require balance — ${overpaidSnippet}, and now ${ev.biggestWeakness.toLowerCase()}. ${bargainSnippet}, which is your lone alibi.`,
  };
}

export async function generateAICommentary(
  evaluations: DeterministicTeamEval[],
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
        battingScore: ev.battingScore,
        bowlingScore: ev.bowlingScore,
        balanceScore: ev.balanceScore,
        formScore: ev.formScore,
        bestBargain: ev.bestBargain,
        mostOverpriced: ev.mostOverpriced,
        biggestWeakness: ev.biggestWeakness,
        bestImpactChoice: ev.bestImpactChoice,
        strengths: ev.strengths,
        weaknesses: ev.weaknesses,
      }));

      const prompt = `You are an entertaining, razor-sharp IPL cricket analyst.
Roast level: ${roastLevel.toUpperCase()} (friendly = light teasing; savage = witty and brutally honest; no_mercy = merciless cricket comedy).
Rules:
1. NEVER change any scores or rankings.
2. NEVER invent statistics, match results, or players not in the input.
3. Focus roasts strictly on cricket decisions, auction bids, purse management, and squad balance — never personal traits.
4. Return ONLY valid JSON: an array of objects with keys: "franchise", "verdict" (2 crisp sentences), "roast" (2-3 punchy sentences).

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
          temperature: 0.75,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                'Respond with JSON object {"reports": [{"franchise": string, "verdict": string, "roast": string}]}.',
            },
            { role: "user", content: prompt },
          ],
        }),
        signal: AbortSignal.timeout(12000),
      });

      if (res.ok) {
        const json = await res.json();
        const rawText = json?.choices?.[0]?.message?.content;
        if (rawText) {
          const parsed = JSON.parse(rawText) as {
            reports?: Array<{ franchise: string; verdict: string; roast: string }>;
          };
          const map = new Map(
            (parsed.reports ?? []).map((r) => [r.franchise.toUpperCase(), r])
          );

          return evaluations.map((ev) => {
            const ai = map.get(ev.franchiseCode.toUpperCase());
            const fallback = buildFallbackCommentary(ev, roastLevel, evaluations.length);
            return {
              ...ev,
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
    return {
      ...ev,
      aiProvider: "deterministic-analyst",
      verdict: fallback.verdict,
      roast: fallback.roast,
      roastLevel,
    };
  });
}
