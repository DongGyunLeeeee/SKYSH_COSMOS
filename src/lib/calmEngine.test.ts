import { describe, expect, it } from 'vitest';
import { assessCalmState, type CalmEngineInput } from './calmEngine';
import type { AggressorSide, CalmRules, OrderbookUnit } from '../types';

const rules: CalmRules = {
  maxExposureKrw: 300000,
  holdingPeriod: '2-3d',
  mode: 'standard',
  requiredRecoveryGates: 2,
  waitSecondsAfterShock: 90,
  hardStopEnabled: true,
  chaseGuardEnabled: true,
  createdAt: '2026-06-28T00:00:00.000Z',
};

const now = 1_800_000;

describe('calmEngine', () => {
  it('classifies a recovered liquidity drop as reviewable by pre-set rules', () => {
    const input = makeInput('panic');
    const assessment = assessCalmState(input, rules);

    expect(assessment.classification.kind).toBe('review');
    expect(assessment.classification.label).toBe('사전 규칙 검토 가능 상태');
  });

  it('classifies weak refill and weak reversal as a hard stop rule', () => {
    const input = makeInput('toxic');
    const assessment = assessCalmState(input, rules);

    expect(assessment.classification.kind).toBe('hard_stop');
    expect(assessment.classification.label).toBe('차분할 때 정한 손대지 않기 규칙 발동');
  });

  it('classifies a fast upward move as chase guard when enabled', () => {
    const input = makeInput('fomo');
    const assessment = assessCalmState(input, rules);

    expect(assessment.classification.kind).toBe('chase_guard');
    expect(assessment.classification.label).toBe('급등 추격 주의');
  });
});

function makeInput(kind: 'panic' | 'toxic' | 'fomo'): CalmEngineInput {
  const base = 1000;
  const prices = Array.from({ length: 37 }, (_, index) => {
    const timestamp = now - 6 * 60 * 1000 + index * 10_000;
    const progress = index / 36;
    const move =
      kind === 'panic'
        ? interpolate(progress, [
            [0, 0],
            [0.55, -0.002],
            [0.78, -0.07],
            [1, -0.04],
          ])
        : kind === 'toxic'
          ? interpolate(progress, [
              [0, 0],
              [0.55, -0.003],
              [0.78, -0.075],
              [1, -0.08],
            ])
          : interpolate(progress, [
              [0, 0],
              [0.55, 0.003],
              [0.85, 0.09],
              [1, 0.105],
            ]);
    return {
      timestamp,
      price: base * (1 + move),
    };
  });

  const trades = prices.flatMap((point, index) =>
    Array.from({ length: 5 }, (_, tradeIndex) => ({
      timestamp: point.timestamp + tradeIndex,
      tradePrice: point.price,
      tradeVolume: kind === 'fomo' ? 18000 : 16000,
      askBid:
        kind === 'fomo'
          ? tradeIndex < 1
            ? 'ASK'
            : 'BID'
          : index < 18
            ? tradeIndex < 3
              ? 'ASK'
              : 'BID'
            : tradeIndex < 5
              ? 'ASK'
              : 'BID',
    }) satisfies {
      timestamp: number;
      tradePrice: number;
      tradeVolume: number;
      askBid: AggressorSide;
    }),
  );

  const btcPrices =
    kind === 'panic'
      ? prices.map((point) => ({ ...point, price: point.price * 100_000 }))
      : prices.map((point, index) => ({
          timestamp: point.timestamp,
          price: 100_000_000 * (1 - index * 0.00005),
        }));

  const orderbooks = prices.map((point, index) => {
    const progress = index / 36;
    const depthScale =
      kind === 'panic'
        ? progress < 0.6
          ? 1
          : progress < 0.92
            ? 0.22
            : 0.95
        : kind === 'toxic'
          ? progress < 0.6
            ? 1
            : 0.16
          : 0.9;
    return {
      timestamp: point.timestamp,
      units: makeOrderbook(point.price, depthScale),
    };
  });

  return {
    market: 'KRW-XRP',
    trades,
    orderbooks,
    prices,
    btcPrices,
    marketPriceHistories: {
      'KRW-XRP': prices,
      'KRW-BTC': btcPrices,
      'KRW-ETH': kind === 'panic' ? prices.map((point) => ({ ...point, price: point.price * 5000 })) : btcPrices,
    },
    now,
  };
}

function makeOrderbook(price: number, depthScale: number): OrderbookUnit[] {
  return Array.from({ length: 10 }, (_, index) => ({
    askPrice: price * (1 + 0.001 + index * 0.0004),
    askSize: 10000 / (index + 1),
    bidPrice: price * (1 - 0.001 - index * 0.0004),
    bidSize: (13000 * depthScale) / (index + 1),
  }));
}

function interpolate(progress: number, points: Array<[number, number]>): number {
  for (let index = 1; index < points.length; index += 1) {
    const [leftProgress, leftValue] = points[index - 1];
    const [rightProgress, rightValue] = points[index];
    if (progress <= rightProgress) {
      const local = (progress - leftProgress) / (rightProgress - leftProgress);
      return leftValue + (rightValue - leftValue) * local;
    }
  }
  return points[points.length - 1][1];
}
