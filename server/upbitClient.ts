import WebSocket from 'ws';
import type {
  MarketState,
  NormalizedMarketEvent,
  OrderbookUpdate,
  TickerUpdate,
  TradeUpdate,
} from '../src/types';

const UPBIT_WS_URL = 'wss://api.upbit.com/websocket/v1';

type EmitMarketEvent = (event: NormalizedMarketEvent) => void;

export class UpbitPublicClient {
  private ws: WebSocket | null = null;
  private reconnectAttempts = 0;
  private stopped = false;

  constructor(
    private readonly markets: string[],
    private readonly emit: EmitMarketEvent,
  ) {}

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.ws?.close();
    this.ws = null;
  }

  private connect(): void {
    const ws = new WebSocket(UPBIT_WS_URL);
    this.ws = ws;

    ws.on('open', () => {
      this.reconnectAttempts = 0;
      ws.send(
        JSON.stringify([
          { ticket: `calm-layer-${Date.now()}` },
          { type: 'ticker', codes: this.markets },
          { type: 'trade', codes: this.markets },
          { type: 'orderbook', codes: this.markets },
        ]),
      );
      this.emitState(true);
    });

    ws.on('message', (raw) => {
      const normalized = normalizeUpbitMessage(raw);
      if (normalized) {
        this.emit(normalized);
      }
    });

    ws.on('error', (error) => {
      this.emitState(false, `Upbit public WebSocket warning: ${error.message}`);
    });

    ws.on('close', () => {
      this.emitState(false, 'Upbit public WebSocket disconnected. Reconnecting.');
      if (!this.stopped) {
        this.scheduleReconnect();
      }
    });
  }

  private scheduleReconnect(): void {
    const delay = Math.min(30_000, 1000 * 2 ** this.reconnectAttempts);
    this.reconnectAttempts += 1;
    setTimeout(() => {
      if (!this.stopped) {
        this.connect();
      }
    }, delay);
  }

  private emitState(connected: boolean, warning?: string): void {
    const state: MarketState = {
      type: 'market_state',
      market: 'ALL',
      timestamp: Date.now(),
      source: 'upbit',
      mode: 'live',
      connected,
      markets: this.markets,
      warning,
    };
    this.emit(state);
  }
}

function normalizeUpbitMessage(raw: WebSocket.RawData): NormalizedMarketEvent | null {
  try {
    const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw);
    const payload = JSON.parse(text) as Record<string, unknown>;
    const type = String(payload.type ?? '');
    const market = String(payload.code ?? '');
    const timestamp = Number(payload.timestamp ?? payload.trade_timestamp ?? Date.now());

    if (!market) {
      return null;
    }

    if (type === 'ticker') {
      const event: TickerUpdate = {
        type: 'ticker',
        market,
        price: Number(payload.trade_price ?? 0),
        signedChangeRate: Number(payload.signed_change_rate ?? 0),
        accTradePrice24h: Number(payload.acc_trade_price_24h ?? 0),
        timestamp,
        source: 'upbit',
      };
      return event;
    }

    if (type === 'trade') {
      const askBid = payload.ask_bid === 'ASK' ? 'ASK' : 'BID';
      const event: TradeUpdate = {
        type: 'trade',
        market,
        tradePrice: Number(payload.trade_price ?? 0),
        tradeVolume: Number(payload.trade_volume ?? 0),
        askBid,
        timestamp,
        source: 'upbit',
      };
      return event;
    }

    if (type === 'orderbook') {
      const units = Array.isArray(payload.orderbook_units)
        ? payload.orderbook_units.map((unit) => {
            const value = unit as Record<string, unknown>;
            return {
              askPrice: Number(value.ask_price ?? 0),
              askSize: Number(value.ask_size ?? 0),
              bidPrice: Number(value.bid_price ?? 0),
              bidSize: Number(value.bid_size ?? 0),
            };
          })
        : [];
      const event: OrderbookUpdate = {
        type: 'orderbook',
        market,
        totalAskSize: Number(payload.total_ask_size ?? 0),
        totalBidSize: Number(payload.total_bid_size ?? 0),
        units,
        timestamp,
        source: 'upbit',
      };
      return event;
    }

    return null;
  } catch {
    return null;
  }
}
