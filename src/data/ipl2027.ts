import rawData from "@/data/ipl2027-raw.json";
import type { FranchiseCode, Player, PlayerRole } from "@/types/auction";

interface RawAuctionPlayer {
  srNo: number;
  setNo: number;
  setCode: string;
  setLabel: string;
  name: string;
  country: string;
  isOverseas: boolean;
  role: PlayerRole;
  battingStyle: string;
  bowlingStyle: string;
  basePriceLakhs: number;
  cua: string;
  prevTeam: string | null;
  caps: { test: number; odi: number; t20: number; ipl: number };
  age: number | null;
}

interface RawRetainedPlayer {
  name: string;
  cleanName: string;
  isTraded: boolean;
  isOverseas: boolean;
  salaryLakhs: number;
  basePriceLakhs: number;
}

interface RawRetainedTeam {
  totalSpentLakhs: number;
  retentionDeductionLakhs: number;
  purseRemainingLakhs: number;
  players: RawRetainedPlayer[];
}

const parsedRaw = rawData as {
  source: string;
  retainedByTeam: Record<FranchiseCode, RawRetainedTeam>;
  auctionPlayers: RawAuctionPlayer[];
};

const KNOWN_RETAINED_ROLES: Record<string, PlayerRole> = {
  "sanju samson": "WK",
  "kl rahul": "WK",
  "rishabh pant": "WK",
  "nicholas pooran": "WK",
  "jos buttler": "WK",
  "quinton de kock": "WK",
  "phil salt": "WK",
  "jitesh sharma": "WK",
  "ishan kishan": "WK",
  "dhruv jurel": "WK",
  "prabhsimran singh": "WK",
  "abishek porel": "WK",
  "urvil patel": "WK",
  "anuj rawat": "WK",
  "kumar kushagra": "WK",
  "donovan ferreira": "WK",
  "ryan rickelton": "WK",
  "josh inglis": "WK",
  "tim seifert": "WK",
  "tom banton": "WK",
  "finn allen": "WK",
  "heinrich klaasen": "WK",
  "ms dhoni": "WK",
  "tristan stubbs": "BAT",
  "rajat patidar": "BAT",
  "devdutt padikkal": "BAT",
  "tim david": "BAT",
  "rovman powell": "BAT",
  "dewald brevis": "BAT",
  "prithvi shaw": "BAT",
  "sarfaraz khan": "BAT",
  "ayush badoni": "BAT",
  "abdul samad": "BAT",
  "manish pandey": "BAT",
  "sameer rizvi": "BAT",
  "vaibhav sooryavanshi": "BAT",
  "ayush mhatre": "BAT",
  "virat kohli": "BAT",
  "rohit sharma": "BAT",
  "suryakumar yadav": "BAT",
  "tilak varma": "BAT",
  "ruturaj gaikwad": "BAT",
  "shubman gill": "BAT",
  "sai sudharsan": "BAT",
  "yashasvi jaiswal": "BAT",
  "rinku singh": "BAT",
  "angkrish raghuvanshi": "BAT",
  "ashutosh sharma": "BAT",
  "shreyas iyer": "BAT",
  "faf du plessis": "BAT",
  "david miller": "BAT",
  "venkatesh iyer": "AR",
  "hardik pandya": "AR",
  "ravindra jadeja": "AR",
  "shivam dube": "AR",
  "axar patel": "AR",
  "sunil narine": "AR",
  "andre russell": "AR",
  "cameron green": "AR",
  "liam livingstone": "AR",
  "sam curran": "AR",
  "glenn maxwell": "AR",
  "marcus stoinis": "AR",
  "krunal pandya": "AR",
  "washington sundar": "AR",
  "abhishek sharma": "AR",
  "nitish kumar reddy": "AR",
  "riyan parag": "AR",
  "naman dhir": "AR",
  "will jacks": "AR",
  "aiden markram": "AR",
  "mitchell marsh": "AR",
  "rahul tewatia": "AR",
  "shahbaz ahmed": "AR",
  "jason holder": "AR",
  "romario shepherd": "AR",
  "shardul thakur": "AR",
  "ramandeep singh": "AR",
  "anukul roy": "AR",
  "glenn phillips": "AR",
  "azmatullah omarzai": "AR",
  "mitchell santner": "AR",
  "jamie overton": "AR",
  "jack edwards": "AR",
  "corbin bosch": "AR",
  "vipraj nigam": "AR",
  "shashank singh": "AR",
  "jasprit bumrah": "BOWL",
  "pat cummins": "BOWL",
  "arshdeep singh": "BOWL",
  "kuldeep yadav": "BOWL",
  "yuzvendra chahal": "BOWL",
  "rashid khan": "AR",
  "varun chakaravarthy": "BOWL",
  "harshit rana": "BOWL",
  "vaibhav arora": "BOWL",
  "mayank yadav": "BOWL",
  "mohammed shami": "BOWL",
  "mohammad siraj": "BOWL",
  "mohammed siraj": "BOWL",
  "josh hazlewood": "BOWL",
  "bhuvneshwar kumar": "BOWL",
  "yash dayal": "BOWL",
  "jofra archer": "BOWL",
  "sandeep sharma": "BOWL",
  "kagiso rabada": "BOWL",
  "noor ahmad": "BOWL",
  "ravi bishnoi": "BOWL",
  "harshal patel": "BOWL",
  "prasidh krishna": "BOWL",
  "mukesh kumar": "BOWL",
  "lungisani ngidi": "BOWL",
  "kyle jamieson": "BOWL",
  "mohsin khan": "BOWL",
  "digvesh rathi": "BOWL",
  "r. sai kishore": "BOWL",
  "rahul chahar": "BOWL",
  "shreyas gopal": "BOWL",
  "mukesh choudhary": "BOWL",
  "akeal hosein": "BOWL",
  "kartik tyagi": "BOWL",
  "manav suthar": "BOWL",
  "m. siddharth": "BOWL",
  "nuwan thushara": "BOWL",
  "jacob duffy": "BOWL",
};

export function getPriceTierSet(basePriceLakhs: number): {
  setNo: number;
  setCode: string;
  setLabel: string;
} {
  if (basePriceLakhs >= 200) {
    return { setNo: 1, setCode: "2CR", setLabel: "Set 1 • ₹2 Cr Base Price" };
  }
  if (basePriceLakhs >= 150) {
    return { setNo: 2, setCode: "1.5CR", setLabel: "Set 2 • ₹1.50 Cr Base Price" };
  }
  if (basePriceLakhs >= 125) {
    return { setNo: 3, setCode: "1.25CR", setLabel: "Set 3 • ₹1.25 Cr Base Price" };
  }
  if (basePriceLakhs >= 100) {
    return { setNo: 4, setCode: "1CR", setLabel: "Set 4 • ₹1 Cr Base Price" };
  }
  if (basePriceLakhs >= 75) {
    return { setNo: 5, setCode: "75L", setLabel: "Set 5 • ₹75 Lakh Base Price" };
  }
  if (basePriceLakhs >= 50) {
    return { setNo: 6, setCode: "50L", setLabel: "Set 6 • ₹50 Lakh Base Price" };
  }
  if (basePriceLakhs >= 40) {
    return { setNo: 7, setCode: "40L", setLabel: "Set 7 • ₹40 Lakh Base Price" };
  }
  return { setNo: 8, setCode: "30L", setLabel: "Set 8 • ₹30 Lakh Base Price" };
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function buildIPL2027Catalog(seedPlayers: Player[]): {
  auctionPlayers: Player[];
  retainedByTeam: Record<
    FranchiseCode,
    {
      purseRemainingLakhs: number;
      totalSpentLakhs: number;
      retentionDeductionLakhs: number;
      players: Array<{ player: Player; salaryLakhs: number; isTraded: boolean }>;
    }
  >;
  allRetainedAsAuctionLots: Player[];
} {
  const seedByName = new Map<string, Player>();
  for (const sp of seedPlayers) {
    seedByName.set(sp.name.toLowerCase(), sp);
  }

  const auctionPlayers: Player[] = parsedRaw.auctionPlayers.map((ap) => {
    const matchedSeed = seedByName.get(ap.name.toLowerCase());
    const marqueeTier: Player["marqueeTier"] =
      ap.basePriceLakhs >= 200
        ? "marquee"
        : ap.cua === "Capped"
        ? "capped"
        : "uncapped";
    const priceSet = getPriceTierSet(ap.basePriceLakhs);

    return {
      id: `ipl27-auc-${ap.srNo}-${slugify(ap.name)}`,
      name: ap.name,
      country: ap.country,
      isOverseas: ap.isOverseas,
      role: ap.role,
      battingStyle: ap.battingStyle,
      bowlingStyle: ap.bowlingStyle,
      basePriceLakhs: ap.basePriceLakhs,
      marqueeTier,
      poolTags: ["ipl-2027-official", "ipl-2027-all-auction"],
      previousTeams: ap.prevTeam ? [ap.prevTeam] : matchedSeed?.previousTeams ?? [],
      photoUrl: matchedSeed?.photoUrl ?? null,
      jerseyNumber: matchedSeed?.jerseyNumber ?? ((ap.srNo % 99) + 1),
      availabilityStatus: "available",
      dataSourceLabel: `TATA IPL 2027 Official List (${ap.setCode})`,
      isVerifiedLiveData: false,
      dataCompleteness: matchedSeed ? "seed_partial" : "incomplete",
      specialties: [
        ap.cua,
        ap.setLabel,
        ...(ap.caps.ipl > 0 ? [`${ap.caps.ipl} IPL Caps`] : []),
        ...(matchedSeed?.specialties.slice(0, 1) ?? []),
      ],
      setNo: priceSet.setNo,
      setCode: priceSet.setCode,
      setLabel: priceSet.setLabel,
      cappedStatus: ap.cua,
      stats: matchedSeed
        ? {
            ...matchedSeed.stats,
            statsNote: `${ap.setLabel} • Official 2027 reserve price ₹${ap.basePriceLakhs}L. Career stats from development seed.`,
          }
        : {
            matches: ap.caps.ipl > 0 ? ap.caps.ipl : null,
            innings: null,
            runs: null,
            battingAvg: null,
            strikeRate: null,
            highestScore: null,
            fifties: null,
            hundreds: null,
            wickets: null,
            bowlingAvg: null,
            economy: null,
            bestBowling: null,
            recentFormSummary: `Official IPL 2027 ${ap.cua} entrant (T20Is: ${ap.caps.t20}, ODIs: ${ap.caps.odi}, Tests: ${ap.caps.test}). Detailed stats not imported.`,
            recentFormRating:
              ap.basePriceLakhs >= 200
                ? 82
                : ap.basePriceLakhs >= 100
                ? 76
                : ap.cua === "Capped"
                ? 72
                : 66,
            seasonStats: [],
            statsNote:
              "Official BCCI IPL 2027 Auction List metadata. Detailed career batting/bowling stats not yet imported via Cricsheet/CSV.",
          },
    };
  });

  const retainedByTeam = {} as Record<
    FranchiseCode,
    {
      purseRemainingLakhs: number;
      totalSpentLakhs: number;
      retentionDeductionLakhs: number;
      players: Array<{ player: Player; salaryLakhs: number; isTraded: boolean }>;
    }
  >;

  const allRetainedAsAuctionLots: Player[] = [];
  let retCounter = 0;

  for (const [teamCode, info] of Object.entries(parsedRaw.retainedByTeam) as Array<
    [FranchiseCode, RawRetainedTeam]
  >) {
    const teamPlayers = info.players.map((rp) => {
      retCounter += 1;
      const matchedSeed = seedByName.get(rp.cleanName.toLowerCase());
      const inferredRole: PlayerRole =
        matchedSeed?.role ??
        KNOWN_RETAINED_ROLES[rp.cleanName.toLowerCase()] ??
        "AR";

      const retPriceSet = getPriceTierSet(rp.basePriceLakhs);
      const player: Player = {
        id: `ipl27-ret-${teamCode.toLowerCase()}-${slugify(rp.cleanName)}`,
        name: rp.cleanName,
        country:
          matchedSeed?.country ?? (rp.isOverseas ? "Overseas" : "India"),
        isOverseas: rp.isOverseas,
        role: inferredRole,
        battingStyle: matchedSeed?.battingStyle ?? "Right-hand bat",
        bowlingStyle: matchedSeed?.bowlingStyle ?? "Unknown",
        basePriceLakhs: rp.basePriceLakhs,
        marqueeTier:
          rp.salaryLakhs >= 1000
            ? "marquee"
            : rp.salaryLakhs >= 200
            ? "capped"
            : "uncapped",
        poolTags: ["ipl-2027-official", "ipl-2027-all-auction"],
        previousTeams: [teamCode],
        photoUrl: matchedSeed?.photoUrl ?? null,
        jerseyNumber: matchedSeed?.jerseyNumber ?? ((retCounter % 99) + 1),
        availabilityStatus: "available",
        dataSourceLabel: `IPL 2027 Retained (${teamCode}${rp.isTraded ? " • Traded" : ""})`,
        isVerifiedLiveData: false,
        dataCompleteness: matchedSeed ? "seed_partial" : "incomplete",
        specialties: [
          `Retained by ${teamCode}`,
          ...(rp.isTraded ? ["Traded"] : []),
          ...(matchedSeed?.specialties.slice(0, 1) ?? []),
        ],
        setNo: retPriceSet.setNo,
        setCode: retPriceSet.setCode,
        setLabel: retPriceSet.setLabel,
        retainedTeam: teamCode,
        retentionSalaryLakhs: rp.salaryLakhs,
        stats: matchedSeed
          ? {
              ...matchedSeed.stats,
              statsNote: `Retained by ${teamCode} for IPL 2027. Career stats from development seed.`,
            }
          : {
              matches: null,
              innings: null,
              runs: null,
              battingAvg: null,
              strikeRate: null,
              highestScore: null,
              fifties: null,
              hundreds: null,
              wickets: null,
              bowlingAvg: null,
              economy: null,
              bestBowling: null,
              recentFormSummary: `Retained by ${teamCode} for IPL 2027. Import Cricsheet/CSV for full career stats.`,
              recentFormRating:
                rp.salaryLakhs >= 1200
                  ? 88
                  : rp.salaryLakhs >= 600
                  ? 82
                  : rp.salaryLakhs >= 200
                  ? 76
                  : 70,
              seasonStats: [],
              statsNote:
                "Official BCCI IPL 2027 Retained List. Career stats not yet imported via Cricsheet/CSV.",
            },
      };

      allRetainedAsAuctionLots.push(player);
      return {
        player,
        salaryLakhs: rp.salaryLakhs,
        isTraded: rp.isTraded,
      };
    });

    retainedByTeam[teamCode] = {
      purseRemainingLakhs: info.purseRemainingLakhs,
      totalSpentLakhs: info.totalSpentLakhs,
      retentionDeductionLakhs: info.retentionDeductionLakhs,
      players: teamPlayers,
    };
  }

  // Sort retained lots by highest base price / salary first so marquee retained stars open the show in all-auction mode
  allRetainedAsAuctionLots.sort(
    (a, b) =>
      (b.retentionSalaryLakhs ?? b.basePriceLakhs) -
      (a.retentionSalaryLakhs ?? a.basePriceLakhs)
  );

  return {
    auctionPlayers,
    retainedByTeam,
    allRetainedAsAuctionLots,
  };
}
