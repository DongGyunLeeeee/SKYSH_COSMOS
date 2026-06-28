export type DataSource = 'upbit' | 'mock';
export type Scenario = 'calm' | 'panic' | 'toxic' | 'fomo';
export type ReplaySpeed = 'fast' | 'demo' | 'slow';

export type CalmRules = {
  maxExposureKrw: number;
  holdingPeriod: 'intraday' | '2-3d' | 'week+';
  mode: 'strict' | 'standard';
  requiredRecoveryGates: 2 | 3;
  waitSecondsAfterShock: 30 | 90 | 180;
  hardStopEnabled: boolean;
  chaseGuardEnabled: boolean;
  createdAt: string;
};

export type AggressorSide = 'ASK' | 'BID';

export type TickerUpdate = {
  type: 'ticker';
  market: string;
  price: number;
  signedChangeRate: number;
  accTradePrice24h: number;
  timestamp: number;
  source: DataSource;
  scenario?: Scenario;
};

export type TradeUpdate = {
  type: 'trade';
  market: string;
  tradePrice: number;
  tradeVolume: number;
  askBid: AggressorSide;
  timestamp: number;
  source: DataSource;
  scenario?: Scenario;
};

export type OrderbookUnit = {
  askPrice: number;
  askSize: number;
  bidPrice: number;
  bidSize: number;
};

export type OrderbookUpdate = {
  type: 'orderbook';
  market: string;
  totalAskSize: number;
  totalBidSize: number;
  units: OrderbookUnit[];
  timestamp: number;
  source: DataSource;
  scenario?: Scenario;
};

export type MarketState = {
  type: 'market_state';
  market: string;
  timestamp: number;
  source: DataSource;
  mode: 'mock' | 'live';
  connected: boolean;
  markets: string[];
  warning?: string;
  scenario?: Scenario;
};

export type NormalizedMarketEvent =
  | TickerUpdate
  | TradeUpdate
  | OrderbookUpdate
  | MarketState;

export type CalmScores = {
  sellVpinPercentile: number;
  refillRatio: number;
  reversalRatio: number;
  relativeWeaknessScore: number;
  spreadPercentile: number;
  informedScore: number;
  panicScore: number;
  confidence: number;
  return3m: number;
  return5m: number;
  lowerLowContinuing: boolean;
  hasReturnPercentileHistory: boolean;
  return3mDropThreshold: number;
  return5mDropThreshold: number;
  return3mSurgeThreshold: number;
  dropShock: boolean;
  fomoSurge: boolean;
  dataQuality: number;
};

export type CalmChecklistItem = {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
};

export type CalmChecklist = {
  sufficientData: boolean;
  dataDetail: string;
  waitSecondsAfterShock: 30 | 90 | 180;
  dropShock: CalmChecklistItem;
  fomoSurge: CalmChecklistItem;
  sellImbalance: CalmChecklistItem;
  recoveryGates: CalmChecklistItem[];
  dangerGates: CalmChecklistItem[];
  recoveryGateCount: number;
  dangerGateCount: number;
  requiredRecoveryGates: 2 | 3;
  finalResult: string;
};

export type CalmClassification =
  | {
      kind: 'calm';
      label: '안정';
      explanation: string[];
      checklist: CalmChecklist;
      scores: CalmScores;
    }
  | {
      kind: 'review';
      label: '사전 규칙 검토 가능 상태';
      explanation: string[];
      checklist: CalmChecklist;
      scores: CalmScores;
    }
  | {
      kind: 'hard_stop';
      label: '차분할 때 정한 손대지 않기 규칙 발동';
      explanation: string[];
      checklist: CalmChecklist;
      scores: CalmScores;
    }
  | {
      kind: 'unknown';
      label: '판단 보류';
      explanation: string[];
      checklist: CalmChecklist;
      scores: CalmScores;
    }
  | {
      kind: 'chase_guard';
      label: '급등 추격 주의';
      explanation: string[];
      checklist: CalmChecklist;
      scores: CalmScores;
    };

export type CalmStatusLabel =
  | '안정'
  | '변동성 증가'
  | '사전 규칙 검토 가능'
  | '손대지 않기 규칙 발동'
  | '판단 보류'
  | '급등 추격 주의';

export type CalmEventCategory =
  | 'calm'
  | 'panic_candidate'
  | 'toxic_candidate'
  | 'fomo_chase'
  | 'unknown';

export type CalmAssessment = {
  market: string;
  asOf: number;
  statusLabel: CalmStatusLabel;
  eventTitle: string;
  eventCategory: CalmEventCategory;
  classification: CalmClassification;
  calmStates: string[];
  latestPrice?: number;
  latestChangeRate?: number;
  scenario?: Scenario;
};

export type UserEventAction =
  | 'seen'
  | 'watched'
  | 'checked_upbit'
  | 'followed_rule'
  | 'broke_rule';

export type CalmEventLog = {
  id: string;
  eventKey: string;
  market: string;
  label: CalmClassification['label'];
  classificationKind: CalmClassification['kind'];
  category: CalmEventCategory;
  action: UserEventAction;
  scenario?: Scenario;
  createdAt: string;
};
