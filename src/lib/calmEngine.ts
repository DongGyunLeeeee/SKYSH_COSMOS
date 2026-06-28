import type {
  AggressorSide,
  CalmAssessment,
  CalmChecklist,
  CalmChecklistItem,
  CalmClassification,
  CalmEventCategory,
  CalmRules,
  CalmScores,
  OrderbookUnit,
  Scenario,
} from '../types';
import { clamp, latestByTimestamp, median, min, percentileRank } from './rollingWindow';

const EPSILON = 1e-9;
const FIVE_MINUTES = 5 * 60 * 1000;
const THREE_MINUTES = 3 * 60 * 1000;
const NINETY_SECONDS = 90 * 1000;
const SIXTY_SECONDS = 60 * 1000;
const DEFAULT_BUCKET_TARGET_KRW = 120_000_000;

export type TradePoint = {
  timestamp: number;
  tradePrice: number;
  tradeVolume: number;
  askBid: AggressorSide;
};

export type OrderbookPoint = {
  timestamp: number;
  units: OrderbookUnit[];
};

export type PricePoint = {
  timestamp: number;
  price: number;
  signedChangeRate?: number;
};

export type CalmEngineInput = {
  market: string;
  trades: TradePoint[];
  orderbooks: OrderbookPoint[];
  prices: PricePoint[];
  btcPrices: PricePoint[];
  marketPriceHistories: Record<string, PricePoint[]>;
  now?: number;
  lastEventAt?: number;
  scenario?: Scenario;
};

export type EngineMarketState = {
  market: string;
  now: number;
  scores: CalmScores;
  checklist: CalmChecklist;
};

type TradeSide = 'buy' | 'sell';

// Upbit marks aggressive executions from the ask side as ASK and from the bid side as BID.
// For Calm Layer, ASK is treated as sell-side aggressive flow and BID as buy-side aggressive flow.
export function getAggressiveTradeSide(askBid: AggressorSide): TradeSide {
  return askBid === 'ASK' ? 'sell' : 'buy';
}

export function calculateIndicators(input: CalmEngineInput): CalmScores {
  const latestPrice = latestByTimestamp(input.prices);
  const now = input.now ?? latestPrice?.timestamp ?? Date.now();
  const prices = input.prices.filter((point) => point.timestamp <= now);
  const trades = input.trades.filter((point) => point.timestamp <= now);
  const orderbooks = input.orderbooks.filter((point) => point.timestamp <= now);
  const sellVpinPercentile = calculateSellVpinPercentile(trades);
  const { refillRatio, spreadPercentile } = calculateRefill(orderbooks, now);
  const reversalRatio = calculateReversal(prices, now);
  const relativeWeaknessScore = calculateRelativeWeakness(
    input.market,
    prices,
    input.btcPrices,
    input.marketPriceHistories,
    now,
  );
  const return3m = calculateSimpleReturn(prices, now, THREE_MINUTES);
  const return5m = calculateSimpleReturn(prices, now, FIVE_MINUTES);
  const returnThresholds = calculateReturnThresholds(prices, now);
  const lowerLowContinuing = calculateLowerLowContinuing(prices, now);
  const dataQuality = calculateDataQuality({ prices, trades, orderbooks, now });
  const dropShock = isDropShock(return3m, return5m, returnThresholds);
  const fomoSurge = isFomoSurge(return3m, return5m, returnThresholds);

  const informedScore =
    100 *
    (0.25 * sellVpinPercentile +
      0.35 * (1 - refillRatio) +
      0.25 * (1 - reversalRatio) +
      0.15 * relativeWeaknessScore);

  const panicScore =
    100 *
    (0.3 * sellVpinPercentile +
      0.35 * refillRatio +
      0.25 * reversalRatio +
      0.1 * (1 - relativeWeaknessScore));

  return {
    sellVpinPercentile,
    refillRatio,
    reversalRatio,
    relativeWeaknessScore,
    spreadPercentile,
    informedScore,
    panicScore,
    confidence: Math.abs(panicScore - informedScore),
    return3m,
    return5m,
    lowerLowContinuing,
    hasReturnPercentileHistory: returnThresholds.hasEnough3m || returnThresholds.hasEnough5m,
    return3mDropThreshold: returnThresholds.drop3m,
    return5mDropThreshold: returnThresholds.drop5m,
    return3mSurgeThreshold: returnThresholds.surge3m,
    dropShock,
    fomoSurge,
    dataQuality,
  };
}

export function detectEvent(
  marketState: EngineMarketState,
  calmRules: CalmRules,
): CalmClassification {
  const scores = marketState.scores;
  const checklist = marketState.checklist;

  if (!checklist.sufficientData) {
    return unknown(withFinalResult(checklist, '판단 보류'), scores, [
      '체크리스트에 필요한 데이터가 아직 충분하지 않습니다.',
      '가격, 체결, 호가 흐름이 더 쌓인 뒤 다시 확인합니다.',
      '결과가 비어 있을 때는 판단을 보류합니다.',
    ]);
  }

  if (calmRules.chaseGuardEnabled && scores.fomoSurge) {
    return {
      kind: 'chase_guard',
      label: '급등 추격 주의',
      explanation: [
        '단기 상승 움직임이 평소보다 큽니다.',
        '추격 판단이 빨라지기 쉬운 구간입니다.',
        '차분할 때 정한 추격 방지 규칙을 먼저 확인합니다.',
      ],
      checklist: withFinalResult(checklist, '급등 추격 주의'),
      scores,
    };
  }

  if (!scores.dropShock) {
    return {
      kind: 'calm',
      label: '안정',
      explanation: [
        '큰 변동 조건이 현재 체크리스트 기준을 통과하지 않았습니다.',
        '체결 쏠림과 회복 증거는 참고 정보로만 봅니다.',
        '차분할 때 정한 계약을 그대로 유지합니다.',
      ],
      checklist: withFinalResult(checklist, '안정'),
      scores,
    };
  }

  if (calmRules.hardStopEnabled && checklist.dangerGateCount >= 2) {
    return {
      kind: 'hard_stop',
      label: '차분할 때 정한 손대지 않기 규칙 발동',
      explanation: [
        '큰 변동 조건이 통과됐고 위험 증거가 2개 이상입니다.',
        '회복보다 위험 쪽 체크리스트가 더 강하게 나타났습니다.',
        '차분할 때 정한 손대지 않기 규칙을 먼저 확인합니다.',
      ],
      checklist: withFinalResult(checklist, '차분할 때 정한 손대지 않기 규칙 발동'),
      scores,
    };
  }

  if (
    scores.sellVpinPercentile >= 0.85 &&
    checklist.recoveryGateCount >= checklist.requiredRecoveryGates
  ) {
    return {
      kind: 'review',
      label: '사전 규칙 검토 가능 상태',
      explanation: [
        '큰 변동 조건과 매도 쏠림 조건이 함께 통과됐습니다.',
        `회복 증거 ${checklist.recoveryGateCount}개가 계약 기준 ${checklist.requiredRecoveryGates}개 이상입니다.`,
        '이 결과는 행동 지시가 아니라 규칙 일치 여부입니다.',
      ],
      checklist: withFinalResult(checklist, '사전 규칙 검토 가능 상태'),
      scores,
    };
  }

  return unknown(withFinalResult(checklist, '판단 보류'), scores, [
    '큰 변동 조건은 통과했지만 체크리스트가 최종 조건을 채우지 못했습니다.',
    '현재 데이터는 판단 보류에 가깝습니다.',
    '실제 거래는 업비트에서 직접 결정하세요.',
  ]);
}

export function assessCalmState(input: CalmEngineInput, calmRules: CalmRules): CalmAssessment {
  const latestPrice = latestByTimestamp(input.prices);
  const now = input.now ?? latestPrice?.timestamp ?? Date.now();
  const scores = calculateIndicators({ ...input, now });
  const checklist = buildChecklist(scores, calmRules);
  const classification = detectEvent(
    { market: input.market, now, scores, checklist },
    calmRules,
  );
  const statusLabel = getStatusLabel(classification);
  const eventCategory = getEventCategory(classification);

  return {
    market: input.market,
    asOf: now,
    statusLabel,
    eventTitle:
      classification.kind === 'calm'
        ? `${formatMarketName(input.market)}은 차분한 범위에 있습니다`
        : `${formatMarketName(input.market)}에 큰 변동이 발생했습니다`,
    eventCategory,
    classification,
    calmStates: summarizeCalmStates(scores),
    latestPrice: latestPrice?.price,
    latestChangeRate: latestPrice?.signedChangeRate,
    scenario: input.scenario,
  };
}

export function formatMarketName(market: string): string {
  const symbol = market.split('-')[1] ?? market;
  return `${symbol}코인`;
}

function buildChecklist(scores: CalmScores, calmRules: CalmRules): CalmChecklist {
  const sufficientData = scores.dataQuality >= 0.55;
  const recoveryGates: CalmChecklistItem[] = [
    {
      id: 'refill',
      label: '호가 회복',
      passed: scores.refillRatio >= 0.6,
      detail: `${formatPercent(scores.refillRatio)} / 기준 60% 이상`,
    },
    {
      id: 'reversal',
      label: '가격 되돌림',
      passed: scores.reversalRatio >= 0.35,
      detail: `${formatPercent(scores.reversalRatio)} / 기준 35% 이상`,
    },
    {
      id: 'spread',
      label: '스프레드 안정',
      passed: scores.spreadPercentile <= 0.85,
      detail: `${formatPercent(scores.spreadPercentile)} / 기준 85% 이하`,
    },
    {
      id: 'relative_weakness',
      label: '상대 약세 제한',
      passed: scores.relativeWeaknessScore <= 0.4,
      detail: `${formatPercent(scores.relativeWeaknessScore)} / 기준 40% 이하`,
    },
  ];
  const dangerGates: CalmChecklistItem[] = [
    {
      id: 'weak_refill',
      label: '호가 회복 부족',
      passed: scores.refillRatio < 0.3,
      detail: `${formatPercent(scores.refillRatio)} / 위험 기준 30% 미만`,
    },
    {
      id: 'weak_reversal',
      label: '되돌림 부족 또는 저점 갱신',
      passed: scores.reversalRatio < 0.15 || scores.lowerLowContinuing,
      detail: `${formatPercent(scores.reversalRatio)} / 저점 갱신 ${scores.lowerLowContinuing ? '있음' : '없음'}`,
    },
    {
      id: 'wide_spread',
      label: '스프레드 확대',
      passed: scores.spreadPercentile >= 0.9,
      detail: `${formatPercent(scores.spreadPercentile)} / 위험 기준 90% 이상`,
    },
    {
      id: 'relative_weakness_high',
      label: 'BTC 대비 상대 약세',
      passed: scores.relativeWeaknessScore >= 0.7,
      detail: `${formatPercent(scores.relativeWeaknessScore)} / 위험 기준 70% 이상`,
    },
  ];
  const recoveryGateCount = recoveryGates.filter((gate) => gate.passed).length;
  const dangerGateCount = dangerGates.filter((gate) => gate.passed).length;

  return {
    sufficientData,
    dataDetail: sufficientData
      ? '체크리스트 계산에 필요한 가격, 체결, 호가 데이터가 확보됐습니다.'
      : '가격, 체결, 호가 데이터가 아직 충분하지 않습니다.',
    waitSecondsAfterShock: calmRules.waitSecondsAfterShock,
    dropShock: {
      id: 'drop_shock',
      label: '큰 변동 조건',
      passed: scores.dropShock,
      detail: scores.hasReturnPercentileHistory
        ? `3분 ${formatSignedPercent(scores.return3m)} / 5분 ${formatSignedPercent(scores.return5m)}`
        : '최근 기록 부족으로 기본 기준 적용: 3분 -3% 또는 5분 -5%',
    },
    fomoSurge: {
      id: 'fomo_surge',
      label: '급등 추격 조건',
      passed: scores.fomoSurge,
      detail: `3분 ${formatSignedPercent(scores.return3m)} / 5분 ${formatSignedPercent(scores.return5m)}`,
    },
    sellImbalance: {
      id: 'sell_imbalance',
      label: '매도 쏠림',
      passed: scores.sellVpinPercentile >= 0.85,
      detail: `${formatPercent(scores.sellVpinPercentile)} / 기준 85% 이상`,
    },
    recoveryGates,
    dangerGates,
    recoveryGateCount,
    dangerGateCount,
    requiredRecoveryGates: calmRules.requiredRecoveryGates,
    finalResult: '판단 보류',
  };
}

function withFinalResult(checklist: CalmChecklist, finalResult: string): CalmChecklist {
  return {
    ...checklist,
    finalResult,
  };
}

function formatPercent(value: number): string {
  return `${Math.round(clamp(value) * 100)}%`;
}

function formatSignedPercent(value: number): string {
  const percent = value * 100;
  return `${percent >= 0 ? '+' : ''}${percent.toFixed(2)}%`;
}

function calculateSellVpinPercentile(trades: TradePoint[]): number {
  if (trades.length < 8) {
    return 0.5;
  }
  const bucketTarget = inferBucketTarget(trades);
  const buckets: number[] = [];
  let buyVolume = 0;
  let sellVolume = 0;
  let bucketVolume = 0;

  for (const trade of trades.sort((a, b) => a.timestamp - b.timestamp)) {
    const quoteVolume = Math.max(0, trade.tradePrice * trade.tradeVolume);
    if (getAggressiveTradeSide(trade.askBid) === 'sell') {
      sellVolume += quoteVolume;
    } else {
      buyVolume += quoteVolume;
    }
    bucketVolume += quoteVolume;

    if (bucketVolume >= bucketTarget) {
      const imbalance = Math.abs(buyVolume - sellVolume) / (bucketTarget + EPSILON);
      const sellPressure = Math.max(
        0,
        (sellVolume - buyVolume) / (sellVolume + buyVolume + EPSILON),
      );
      buckets.push(clamp(imbalance * sellPressure));
      buyVolume = 0;
      sellVolume = 0;
      bucketVolume = 0;
    }
  }

  const recentBuckets = buckets.slice(-500);
  if (recentBuckets.length < 2) {
    return estimateRecentSellPressure(trades);
  }
  const current = recentBuckets[recentBuckets.length - 1];
  return percentileRank(recentBuckets, current);
}

function estimateRecentSellPressure(trades: TradePoint[]): number {
  const latestTrade = latestByTimestamp(trades);
  if (!latestTrade) {
    return 0.5;
  }
  const recent = trades.filter((trade) => trade.timestamp >= latestTrade.timestamp - NINETY_SECONDS);
  let buyVolume = 0;
  let sellVolume = 0;
  for (const trade of recent) {
    const quoteVolume = Math.max(0, trade.tradePrice * trade.tradeVolume);
    if (getAggressiveTradeSide(trade.askBid) === 'sell') {
      sellVolume += quoteVolume;
    } else {
      buyVolume += quoteVolume;
    }
  }
  return clamp((sellVolume - buyVolume) / (sellVolume + buyVolume + EPSILON));
}

function inferBucketTarget(trades: TradePoint[]): number {
  const minuteVolumes = new Map<number, number>();
  for (const trade of trades) {
    const minute = Math.floor(trade.timestamp / SIXTY_SECONDS);
    const quoteVolume = Math.max(0, trade.tradePrice * trade.tradeVolume);
    minuteVolumes.set(minute, (minuteVolumes.get(minute) ?? 0) + quoteVolume);
  }
  const values = [...minuteVolumes.values()].filter((value) => value > 0);
  if (values.length >= 3) {
    return Math.max(median(values) * 3, 10_000_000);
  }
  return DEFAULT_BUCKET_TARGET_KRW;
}

function calculateRefill(
  orderbooks: OrderbookPoint[],
  now: number,
): { refillRatio: number; spreadPercentile: number } {
  const recent = orderbooks
    .filter((snapshot) => snapshot.timestamp >= now - FIVE_MINUTES)
    .sort((a, b) => a.timestamp - b.timestamp);

  if (recent.length < 3) {
    return { refillRatio: 0.5, spreadPercentile: 0.5 };
  }

  const depthSeries = recent.map((snapshot) => ({
    timestamp: snapshot.timestamp,
    depth: calculateBidDepth05(snapshot.units),
  }));
  const baselineDepth = median(depthSeries.map((point) => point.depth));
  const recentMinDepth = min(
    depthSeries
      .filter((point) => point.timestamp >= now - SIXTY_SECONDS)
      .map((point) => point.depth),
  );
  const currentDepth = depthSeries[depthSeries.length - 1]?.depth ?? baselineDepth;
  const refillRatio =
    baselineDepth <= recentMinDepth + EPSILON
      ? 0.5
      : clamp((currentDepth - recentMinDepth) / (baselineDepth - recentMinDepth + EPSILON));

  const spreads = recent.map((snapshot) => calculateSpread(snapshot.units));
  const currentSpread = spreads[spreads.length - 1] ?? 0;
  const spreadPercentile = percentileRank(spreads, currentSpread);

  return { refillRatio, spreadPercentile };
}

function calculateBidDepth05(units: OrderbookUnit[]): number {
  const bestAsk = units[0]?.askPrice;
  const bestBid = units[0]?.bidPrice;
  if (!bestAsk || !bestBid) {
    return 0;
  }
  const mid = (bestAsk + bestBid) / 2;
  const lowerBound = mid * 0.995;
  return units
    .filter((unit) => unit.bidPrice >= lowerBound && unit.bidPrice <= mid)
    .reduce((sum, unit) => sum + unit.bidPrice * unit.bidSize, 0);
}

function calculateSpread(units: OrderbookUnit[]): number {
  const bestAsk = units[0]?.askPrice;
  const bestBid = units[0]?.bidPrice;
  if (!bestAsk || !bestBid) {
    return 0;
  }
  const mid = (bestAsk + bestBid) / 2;
  return mid > 0 ? (bestAsk - bestBid) / mid : 0;
}

function calculateReversal(prices: PricePoint[], now: number): number {
  const currentPrice = latestByTimestamp(prices.filter((point) => point.timestamp <= now))?.price;
  const beforeWindow = prices.filter(
    (point) => point.timestamp >= now - NINETY_SECONDS && point.timestamp <= now - SIXTY_SECONDS,
  );
  const recentWindow = prices.filter((point) => point.timestamp >= now - NINETY_SECONDS);

  if (!currentPrice || beforeWindow.length === 0 || recentWindow.length === 0) {
    return 0.5;
  }

  const priceBefore = median(beforeWindow.map((point) => point.price));
  const recentLow = Math.min(...recentWindow.map((point) => point.price));
  if (priceBefore <= recentLow) {
    return 0.5;
  }
  return clamp((currentPrice - recentLow) / (priceBefore - recentLow + EPSILON));
}

function calculateRelativeWeakness(
  market: string,
  prices: PricePoint[],
  btcPrices: PricePoint[],
  marketPriceHistories: Record<string, PricePoint[]>,
  now: number,
): number {
  const assetReturn5m = calculateLogReturn(prices, now, FIVE_MINUTES);
  const btcReturn5m =
    market === 'KRW-BTC' ? assetReturn5m : calculateLogReturn(btcPrices, now, FIVE_MINUTES);
  const marketReturns = Object.values(marketPriceHistories)
    .map((history) => calculateLogReturn(history, now, FIVE_MINUTES))
    .filter(Number.isFinite);
  const marketMedianReturn5m = marketReturns.length ? median(marketReturns) : 0;
  const excessReturn = assetReturn5m - 0.5 * btcReturn5m - 0.5 * marketMedianReturn5m;

  if (!Number.isFinite(excessReturn) || excessReturn >= 0) {
    return 0;
  }
  return clamp(Math.abs(excessReturn) / 0.03);
}

function calculateLogReturn(prices: PricePoint[], now: number, windowMs: number): number {
  const current = latestByTimestamp(prices.filter((point) => point.timestamp <= now));
  const previous = getReferencePrice(prices, now - windowMs);
  if (!current || !previous || current.price <= 0 || previous.price <= 0) {
    return 0;
  }
  return Math.log(current.price / previous.price);
}

function calculateSimpleReturn(prices: PricePoint[], now: number, windowMs: number): number {
  const current = latestByTimestamp(prices.filter((point) => point.timestamp <= now));
  const previous = getReferencePrice(prices, now - windowMs);
  if (!current || !previous || previous.price <= 0) {
    return 0;
  }
  return (current.price - previous.price) / previous.price;
}

function isDropShock(
  return3m: number,
  return5m: number,
  thresholds: ReturnThresholds,
): boolean {
  const drop3m = thresholds.hasEnough3m ? return3m < thresholds.drop3m : return3m <= -0.03;
  const drop5m = thresholds.hasEnough5m ? return5m < thresholds.drop5m : return5m <= -0.05;
  return drop3m || drop5m;
}

function isFomoSurge(
  return3m: number,
  return5m: number,
  thresholds: ReturnThresholds,
): boolean {
  return (thresholds.hasEnough3m && return3m > thresholds.surge3m) || return5m >= 0.08;
}

type ReturnThresholds = {
  hasEnough3m: boolean;
  hasEnough5m: boolean;
  drop3m: number;
  drop5m: number;
  surge3m: number;
};

function calculateReturnThresholds(prices: PricePoint[], now: number): ReturnThresholds {
  const returns3m = calculateRollingReturns(prices, now, THREE_MINUTES);
  const returns5m = calculateRollingReturns(prices, now, FIVE_MINUTES);
  const hasEnough3m = returns3m.length >= 10;
  const hasEnough5m = returns5m.length >= 8;

  return {
    hasEnough3m,
    hasEnough5m,
    drop3m: hasEnough3m ? quantile(returns3m, 0.05) : -0.03,
    drop5m: hasEnough5m ? quantile(returns5m, 0.03) : -0.05,
    surge3m: hasEnough3m ? quantile(returns3m, 0.99) : 0.05,
  };
}

function calculateRollingReturns(prices: PricePoint[], now: number, windowMs: number): number[] {
  const sorted = prices
    .filter((point) => point.timestamp <= now - windowMs)
    .slice()
    .sort((a, b) => a.timestamp - b.timestamp);
  const returns: number[] = [];
  for (const point of sorted) {
    const previous = getReferencePrice(sorted, point.timestamp - windowMs);
    if (!previous || previous.timestamp === point.timestamp || previous.price <= 0) {
      continue;
    }
    returns.push((point.price - previous.price) / previous.price);
  }
  return returns.filter(Number.isFinite);
}

function quantile(values: number[], q: number): number {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length === 0) {
    return 0;
  }
  const position = (sorted.length - 1) * clamp(q);
  const base = Math.floor(position);
  const rest = position - base;
  const next = sorted[base + 1];
  if (next === undefined) {
    return sorted[base];
  }
  return sorted[base] + rest * (next - sorted[base]);
}

function calculateLowerLowContinuing(prices: PricePoint[], now: number): boolean {
  const currentWindow = prices.filter((point) => point.timestamp >= now - SIXTY_SECONDS);
  const previousWindow = prices.filter(
    (point) => point.timestamp >= now - 2 * SIXTY_SECONDS && point.timestamp < now - SIXTY_SECONDS,
  );
  const latest = latestByTimestamp(prices.filter((point) => point.timestamp <= now));
  if (!latest || currentWindow.length < 2 || previousWindow.length < 2) {
    return false;
  }
  const currentLow = Math.min(...currentWindow.map((point) => point.price));
  const previousLow = Math.min(...previousWindow.map((point) => point.price));
  return currentLow < previousLow * 0.998 && latest.price <= currentLow * 1.004;
}

function getReferencePrice(prices: PricePoint[], targetTimestamp: number): PricePoint | undefined {
  const sorted = prices.slice().sort((a, b) => a.timestamp - b.timestamp);
  const atOrBefore = sorted.filter((point) => point.timestamp <= targetTimestamp);
  if (atOrBefore.length > 0) {
    return atOrBefore[atOrBefore.length - 1];
  }
  return sorted[0];
}

function calculateDataQuality(input: {
  prices: PricePoint[];
  trades: TradePoint[];
  orderbooks: OrderbookPoint[];
  now: number;
}): number {
  const recentPrices = input.prices.filter((point) => point.timestamp >= input.now - FIVE_MINUTES);
  const recentTrades = input.trades.filter((point) => point.timestamp >= input.now - FIVE_MINUTES);
  const recentOrderbooks = input.orderbooks.filter(
    (point) => point.timestamp >= input.now - FIVE_MINUTES,
  );
  const priceScore = clamp(recentPrices.length / 20);
  const tradeScore = clamp(recentTrades.length / 40);
  const orderbookScore = clamp(recentOrderbooks.length / 10);
  return (priceScore + tradeScore + orderbookScore) / 3;
}

function unknown(
  checklist: CalmChecklist,
  scores: CalmScores,
  explanation: string[],
): CalmClassification {
  return {
    kind: 'unknown',
    label: '판단 보류',
    explanation,
    checklist,
    scores,
  };
}

function getStatusLabel(classification: CalmClassification): CalmAssessment['statusLabel'] {
  if (classification.kind === 'calm') {
    return '안정';
  }
  if (classification.kind === 'review') {
    return '사전 규칙 검토 가능';
  }
  if (classification.kind === 'hard_stop') {
    return '손대지 않기 규칙 발동';
  }
  if (classification.kind === 'chase_guard') {
    return '급등 추격 주의';
  }
  return '판단 보류';
}

function getEventCategory(classification: CalmClassification): CalmEventCategory {
  if (classification.kind === 'calm') {
    return 'calm';
  }
  if (classification.kind === 'review') {
    return 'panic_candidate';
  }
  if (classification.kind === 'hard_stop') {
    return 'toxic_candidate';
  }
  if (classification.kind === 'chase_guard') {
    return 'fomo_chase';
  }
  return 'unknown';
}

function summarizeCalmStates(scores: CalmScores): string[] {
  const states: string[] = [];
  states.push(scores.refillRatio >= 0.62 ? '호가 회복 중' : '호가 약함');
  if (scores.sellVpinPercentile >= 0.65) {
    states.push('매도 쏠림 있음');
  }
  if (scores.reversalRatio >= 0.55) {
    states.push('가격 되돌림 일부 있음');
  }
  if (scores.relativeWeaknessScore >= 0.55) {
    states.push('BTC 대비 상대 약세');
  }
  if (states.length < 3) {
    states.push('판단 보류');
  }
  return states.slice(0, 4);
}
