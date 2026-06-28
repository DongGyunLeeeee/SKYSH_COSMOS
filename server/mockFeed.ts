import type {
  AggressorSide,
  MarketState,
  NormalizedMarketEvent,
  OrderbookUnit,
  ReplaySpeed,
  Scenario,
} from '../src/types';

type EmitMarketEvent = (event: NormalizedMarketEvent) => void;

type MarketRuntime = {
  basePrice: number;
  currentPrice: number;
  phase: number;
};

const DEFAULT_BASE_PRICES: Record<string, number> = {
  'KRW-BTC': 100_000_000,
  'KRW-ETH': 5_200_000,
  'KRW-XRP': 3_100,
  'KRW-SOL': 205_000,
};

const REPLAY_FRAME_DELAY_MS: Record<ReplaySpeed, number> = {
  fast: 90,
  demo: 280,
  slow: 650,
};

export class MockFeed {
  private timer: NodeJS.Timeout | null = null;
  private replayTimers: NodeJS.Timeout[] = [];
  private replayActive = false;
  private readonly runtime = new Map<string, MarketRuntime>();

  constructor(
    private readonly markets: string[],
    private readonly emit: EmitMarketEvent,
  ) {
    markets.forEach((market, index) => {
      const basePrice = DEFAULT_BASE_PRICES[market] ?? 1000 * (index + 1);
      this.runtime.set(market, {
        basePrice,
        currentPrice: basePrice,
        phase: index * 0.7,
      });
    });
  }

  start(): void {
    this.emitState('calm');
    this.timer = setInterval(() => {
      const now = Date.now();
      this.markets.forEach((market) => this.emitCalmTick(market, now));
    }, 1000);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
    this.clearReplayTimers();
  }

  playScenario(scenario: Scenario, market: string, speed: ReplaySpeed = 'demo'): void {
    this.clearReplayTimers();
    this.replayActive = true;
    const targetMarket = this.markets.includes(market) ? market : this.markets[0];
    this.emitState(scenario);
    const frames = buildScenarioFrames(scenario, this.getRuntime(targetMarket).basePrice);
    const replayStart = Date.now();
    const frameDelayMs = REPLAY_FRAME_DELAY_MS[speed];

    frames.forEach((frame, index) => {
      const timer = setTimeout(() => {
        const timestamp = replayStart - 6 * 60 * 1000 + index * 10_000;
        this.emitFrame(targetMarket, timestamp, frame.price, scenario, frame);
        this.getRuntime(targetMarket).currentPrice = frame.price;
        this.emitContextFrames(targetMarket, timestamp, scenario, index, frames.length);
      }, index * frameDelayMs);
      this.replayTimers.push(timer);
    });

    const completeTimer = setTimeout(() => {
      this.replayActive = false;
    }, frames.length * frameDelayMs + 500);
    this.replayTimers.push(completeTimer);
  }

  private emitCalmTick(market: string, timestamp: number): void {
    if (this.replayActive) {
      return;
    }
    const runtime = this.getRuntime(market);
    runtime.phase += 0.08;
    const drift = Math.sin(runtime.phase) * 0.0015 + Math.cos(runtime.phase * 0.4) * 0.0007;
    runtime.currentPrice = runtime.basePrice * (1 + drift);
    this.emitFrame(market, timestamp, runtime.currentPrice, 'calm', {
      price: runtime.currentPrice,
      sellBias: 0.48,
      depthScale: 1,
      spreadScale: 1,
      volumeScale: 0.75,
    });
  }

  private emitFrame(
    market: string,
    timestamp: number,
    price: number,
    scenario: Scenario,
    frame: ScenarioFrame,
  ): void {
    const runtime = this.getRuntime(market);
    const signedChangeRate = price / runtime.basePrice - 1;
    const units = createOrderbook(price, frame.depthScale, frame.spreadScale);
    const totalAskSize = units.reduce((sum, unit) => sum + unit.askSize, 0);
    const totalBidSize = units.reduce((sum, unit) => sum + unit.bidSize, 0);

    this.emit({
      type: 'ticker',
      market,
      price,
      signedChangeRate,
      accTradePrice24h: price * 250_000,
      timestamp,
      source: 'mock',
      scenario,
    });

    this.emit({
      type: 'orderbook',
      market,
      totalAskSize,
      totalBidSize,
      units,
      timestamp,
      source: 'mock',
      scenario,
    });

    for (let index = 0; index < 4; index += 1) {
      const askBid: AggressorSide = index / 4 < frame.sellBias ? 'ASK' : 'BID';
      const quoteVolume = price * frame.volumeScale * (9000 + index * 1400);
      this.emit({
        type: 'trade',
        market,
        tradePrice: price * (1 + (index - 1.5) * 0.00015),
        tradeVolume: Math.max(0.0001, quoteVolume / price),
        askBid,
        timestamp: timestamp + index,
        source: 'mock',
        scenario,
      });
    }
  }

  private emitContextFrames(
    targetMarket: string,
    timestamp: number,
    scenario: Scenario,
    index: number,
    frameCount: number,
  ): void {
    const progress = index / Math.max(1, frameCount - 1);
    this.markets
      .filter((market) => market !== targetMarket)
      .forEach((market) => {
        const runtime = this.getRuntime(market);
        const sharedMove =
          scenario === 'panic'
            ? interpolate(progress, [
                [0, 0],
                [0.55, -0.002],
                [0.82, -0.042],
                [1, -0.032],
              ])
            : scenario === 'fomo'
              ? interpolate(progress, [
                  [0, 0],
                  [0.58, 0.002],
                  [1, 0.026],
                ])
              : 0;
        const price = runtime.basePrice * (1 + sharedMove);
        this.emitFrame(market, timestamp, price, scenario, {
          price,
          sellBias: scenario === 'panic' ? 0.62 : 0.48,
          depthScale: scenario === 'panic' ? 0.88 : 1,
          spreadScale: scenario === 'panic' ? 1.15 : 1,
          volumeScale: 0.65,
        });
        runtime.currentPrice = price;
      });
  }

  private getRuntime(market: string): MarketRuntime {
    const runtime = this.runtime.get(market);
    if (!runtime) {
      const fallback = { basePrice: 1000, currentPrice: 1000, phase: 0 };
      this.runtime.set(market, fallback);
      return fallback;
    }
    return runtime;
  }

  private emitState(scenario: Scenario): void {
    const state: MarketState = {
      type: 'market_state',
      market: 'ALL',
      timestamp: Date.now(),
      source: 'mock',
      mode: 'mock',
      connected: true,
      markets: this.markets,
      scenario,
    };
    this.emit(state);
  }

  private clearReplayTimers(): void {
    this.replayTimers.forEach((timer) => clearTimeout(timer));
    this.replayTimers = [];
    this.replayActive = false;
  }
}

type ScenarioFrame = {
  price: number;
  sellBias: number;
  depthScale: number;
  spreadScale: number;
  volumeScale: number;
};

function buildScenarioFrames(scenario: Scenario, basePrice: number): ScenarioFrame[] {
  const frameCount = 38;
  return Array.from({ length: frameCount }, (_, index) => {
    const progress = index / (frameCount - 1);
    if (scenario === 'panic') {
      const drop = interpolate(progress, [
        [0, 0],
        [0.48, -0.003],
        [0.72, -0.064],
        [1, -0.038],
      ]);
      return {
        price: basePrice * (1 + drop),
        sellBias: progress < 0.48 ? 0.52 : 0.84,
        depthScale: progress < 0.58 ? 1 : progress < 0.92 ? 0.24 : 0.92,
        spreadScale: progress < 0.58 ? 1 : progress < 0.92 ? 2.1 : 1.15,
        volumeScale: progress < 0.48 ? 0.8 : 2.6,
      };
    }

    if (scenario === 'toxic') {
      const drop = interpolate(progress, [
        [0, 0],
        [0.48, -0.004],
        [0.72, -0.076],
        [1, -0.081],
      ]);
      return {
        price: basePrice * (1 + drop),
        sellBias: progress < 0.48 ? 0.54 : 0.92,
        depthScale: progress < 0.58 ? 1 : 0.18,
        spreadScale: progress < 0.58 ? 1 : 3.2,
        volumeScale: progress < 0.48 ? 0.9 : 3,
      };
    }

    if (scenario === 'fomo') {
      const lift = interpolate(progress, [
        [0, 0],
        [0.52, 0.004],
        [0.82, 0.084],
        [1, 0.103],
      ]);
      return {
        price: basePrice * (1 + lift),
        sellBias: progress < 0.52 ? 0.46 : 0.18,
        depthScale: progress < 0.52 ? 1 : 0.82,
        spreadScale: progress < 0.52 ? 1 : 1.8,
        volumeScale: progress < 0.52 ? 0.8 : 3.1,
      };
    }

    const wave = Math.sin(progress * Math.PI * 4) * 0.002;
    return {
      price: basePrice * (1 + wave),
      sellBias: 0.49,
      depthScale: 1,
      spreadScale: 1,
      volumeScale: 0.7,
    };
  });
}

function createOrderbook(price: number, depthScale: number, spreadScale: number): OrderbookUnit[] {
  const spread = 0.0008 * spreadScale;
  return Array.from({ length: 10 }, (_, index) => {
    const step = index * 0.00045;
    const bidPrice = price * (1 - spread - step);
    const askPrice = price * (1 + spread + step);
    const bidSize = ((120_000_000 / price) * depthScale * (1 - index * 0.045)) / 10;
    const askSize = ((105_000_000 / price) * (1 + (spreadScale - 1) * 0.25)) / 10;
    return {
      askPrice,
      askSize,
      bidPrice,
      bidSize: Math.max(0, bidSize),
    };
  });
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
