export type FranchiseCode =
  | "CSK"
  | "MI"
  | "RCB"
  | "KKR"
  | "SRH"
  | "RR"
  | "DC"
  | "PBKS"
  | "GT"
  | "LSG";

export type RoomStatus =
  | "waiting"
  | "ready"
  | "in_progress"
  | "paused"
  | "completed"
  | "closed";

export type ParticipantRole = "player" | "spectator";

export type RoomThemeId =
  | "ipl-broadcast"
  | "dark-stadium"
  | "neon-cricket"
  | "royal-gold"
  | "classic-cricket";

export type PlayerRole = "BAT" | "BOWL" | "AR" | "WK";

export type BasePriceMode = "standard" | "uniform_50l" | "uniform_200l";

export type BidIncrementMode =
  | "ipl_tiered"
  | "fixed_25l"
  | "fixed_50l"
  | "fixed_100l";

export type AuctionFormat = "standard" | "marquee_first" | "accelerated";

export type RoastLevel = "friendly" | "savage" | "no_mercy";

export type LotStatus =
  | "idle"
  | "bidding"
  | "paused"
  | "sold"
  | "unsold"
  | "completed";

export interface Franchise {
  code: FranchiseCode;
  name: string;
  shortName: string;
  primaryColor: string;
  secondaryColor: string;
  textColor: string;
  city: string;
  tagline: string;
}

export interface RoomTheme {
  id: RoomThemeId;
  name: string;
  description: string;
  bgPrimary: string;
  bgSecondary: string;
  accentPrimary: string;
  accentSecondary: string;
  cardBg: string;
  borderSubtle: string;
  timerColor: string;
  buttonGradient: string;
}

export interface SeasonStat {
  season: number;
  team: string;
  matches: number;
  runs?: number;
  strikeRate?: number;
  wickets?: number;
  economy?: number;
}

export interface PlayerStats {
  matches: number | null;
  innings: number | null;
  runs: number | null;
  battingAvg: number | null;
  strikeRate: number | null;
  highestScore: string | null;
  fifties: number | null;
  hundreds: number | null;
  wickets: number | null;
  bowlingAvg: number | null;
  economy: number | null;
  bestBowling: string | null;
  recentFormSummary: string | null;
  recentFormRating: number | null;
  seasonStats: SeasonStat[];
  statsNote: string;
}

export interface Player {
  id: string;
  name: string;
  country: string;
  isOverseas: boolean;
  role: PlayerRole;
  battingStyle: string;
  bowlingStyle: string;
  basePriceLakhs: number;
  marqueeTier: "marquee" | "capped" | "uncapped";
  poolTags: string[];
  previousTeams: string[];
  photoUrl: string | null;
  jerseyNumber: number;
  availabilityStatus: "available" | "injured" | "unavailable";
  dataSourceLabel: string;
  isVerifiedLiveData: boolean;
  dataCompleteness: "verified" | "seed_partial" | "incomplete";
  specialties: string[];
  setNo?: number;
  setCode?: string;
  setLabel?: string;
  cappedStatus?: string;
  retainedTeam?: FranchiseCode;
  retentionSalaryLakhs?: number;
  stats: PlayerStats;
}

export interface RoomSettings {
  seasonPool: string;
  startingPurseLakhs: number;
  minSquadSize: number;
  maxSquadSize: number;
  maxOverseas: number;
  basePriceMode: BasePriceMode;
  bidIncrementMode: BidIncrementMode;
  timerDurationSec: number;
  auctionFormat: AuctionFormat;
  enabledFranchises: FranchiseCode[];
  roastLevel: RoastLevel;
  tradeCardsPerTeam: number;
}

export interface RoomMember {
  id: string;
  displayName: string;
  role: ParticipantRole;
  franchiseCode: FranchiseCode | null;
  isHost: boolean;
  isKicked: boolean;
  isConnected: boolean;
  purseRemainingLakhs: number;
  tradeCardsUsed: number;
  joinedAt: string;
  lastSeenAt: string;
}

export interface AuctionLot {
  id: string;
  playerId: string;
  lotOrder: number;
  basePriceLakhs: number;
  customTimerSec: number | null;
  status: "pending" | "active" | "sold" | "unsold" | "skipped";
  soldToMemberId: string | null;
  soldToFranchise: FranchiseCode | null;
  soldPriceLakhs: number | null;
  roundNumber: number;
  setNo?: number;
  setCode?: string;
  setLabel?: string;
}

export interface AuctionState {
  currentLotIndex: number;
  currentPlayerId: string | null;
  lotStatus: LotStatus;
  currentBidLakhs: number;
  highestBidderMemberId: string | null;
  highestBidderFranchise: FranchiseCode | null;
  timerDurationSec: number;
  timerEndsAt: string | null;
  pausedRemainingMs: number | null;
  autoAdvanceAt?: string | null;
  passedMemberIds: string[];
  version: number;
  lastTransitionNote: string | null;
}

export interface BidRecord {
  id: string;
  playerId: string;
  memberId: string;
  franchiseCode: FranchiseCode;
  amountLakhs: number;
  createdAt: string;
}

export interface AuctionEvent {
  id: string;
  eventType:
    | "room_created"
    | "member_joined"
    | "franchise_selected"
    | "auction_started"
    | "lot_started"
    | "bid"
    | "pass"
    | "paused"
    | "resumed"
    | "sold"
    | "unsold"
    | "skipped"
    | "corrected"
    | "re_auction"
    | "theme_changed"
    | "auction_completed"
    | "member_removed"
    | "xi_submitted"
    | "evaluations_generated"
    | "trade_proposed"
    | "trade_accepted"
    | "trade_expired"
    | "trade_cards_updated";
  actorMemberId: string | null;
  franchiseCode: FranchiseCode | null;
  playerId: string | null;
  amountLakhs: number | null;
  summary: string;
  createdAt: string;
}

export interface SquadEntry {
  id: string;
  memberId: string;
  franchiseCode: FranchiseCode;
  playerId: string;
  purchasePriceLakhs: number;
  acquiredAt: string;
  isRetained?: boolean;
}

export interface PlayingXISubmission {
  memberId: string;
  franchiseCode: FranchiseCode;
  playerIds: string[];
  captainId: string;
  viceCaptainId: string;
  impactPlayerId: string;
  submittedAt: string;
}

export interface TeamEvaluation {
  memberId: string;
  franchiseCode: FranchiseCode;
  ownerName: string;
  rank: number;
  overallScore: number;
  battingScore: number;
  bowlingScore: number;
  balanceScore: number;
  formScore: number;
  playingXiScore: number;
  impactPlayerScore: number;
  overallSquadScore: number;
  subScores: {
    topOrder: number;
    middleOrder: number;
    finishing: number;
    powerplayBowling: number;
    deathBowling: number;
    spinAttack: number;
    allRounders: number;
    wicketkeeping: number;
    overseasBalance: number;
    benchStrength: number;
    auctionValue: number;
  };
  selectedCaptain: { playerId: string; playerName: string } | null;
  selectedViceCaptain: { playerId: string; playerName: string } | null;
  recommendedCaptain: {
    playerId: string;
    playerName: string;
    role: PlayerRole;
    reason: string;
  } | null;
  playingXiSummary: string;
  impactVerdict: string;
  overallSquadVerdict: string;
  captainVerdict: string;
  bestBargain: { playerId: string; playerName: string; priceLakhs: number; note: string } | null;
  mostOverpriced: { playerId: string; playerName: string; priceLakhs: number; note: string } | null;
  biggestWeakness: string;
  bestImpactChoice: string;
  strengths: string[];
  weaknesses: string[];
  aiProvider: string;
  verdict: string;
  roast: string;
  roastLevel: RoastLevel;
}

export type TradeStatus =
  | "open"
  | "accepted"
  | "declined"
  | "cancelled"
  | "expired";

export interface TradeProposal {
  id: string;
  proposerMemberId: string;
  proposerFranchise: FranchiseCode;
  targetFranchise: FranchiseCode | null;
  offerPlayerIds: string[];
  offerCashLakhs: number;
  requestPlayerIds: string[];
  requestCashLakhs: number;
  note: string | null;
  status: TradeStatus;
  acceptedByMemberId: string | null;
  acceptedByFranchise: FranchiseCode | null;
  createdAt: string;
  expiresAt: string;
  resolvedAt: string | null;
}

export interface ChatMessage {
  id: string;
  memberId: string | null;
  senderName: string;
  senderRole: "player" | "spectator" | "system";
  franchiseCode: FranchiseCode | null;
  messageType: "text" | "gif" | "system" | "reaction";
  content: string;
  gifUrl: string | null;
  createdAt: string;
}

export interface PublicRoomSnapshot {
  room: {
    id: string;
    code: string;
    name: string;
    status: RoomStatus;
    themeId: RoomThemeId;
    isEntryLocked: boolean;
    createdAt: string;
    updatedAt: string;
  };
  settings: RoomSettings;
  members: RoomMember[];
  auction: AuctionState;
  lots: AuctionLot[];
  bids: BidRecord[];
  events: AuctionEvent[];
  squads: SquadEntry[];
  trades: TradeProposal[];
  submissions: PlayingXISubmission[];
  evaluations: TeamEvaluation[];
  chatMessages: ChatMessage[];
  players: Player[];
  serverNow: string;
}

export type SyncScope = "full" | "bid" | "lot" | "chat";

export interface RoomSyncDelta {
  version: number;
  updatedAt: string;
  serverNow: string;
  scope: SyncScope;
  roomStatus: RoomStatus;
  auction: AuctionState;
  members?: RoomMember[];
  changedLots?: AuctionLot[];
  latestBids?: BidRecord[];
  latestSquadEntry?: SquadEntry | null;
  latestChats?: ChatMessage[];
  latestEvents?: AuctionEvent[];
}
