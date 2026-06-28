import http from 'node:http';
import WebSocket, { WebSocketServer } from 'ws';
import { MockFeed } from './mockFeed';
import { UpbitPublicClient } from './upbitClient';
import type { NormalizedMarketEvent, ReplaySpeed, Scenario } from '../src/types';

const PORT = Number(process.env.PORT ?? 8787);
const MARKETS = (process.env.MARKETS ?? 'KRW-BTC,KRW-ETH,KRW-XRP,KRW-SOL')
  .split(',')
  .map((market) => market.trim().toUpperCase())
  .filter(Boolean);
const MODE = process.env.DATA_MODE === 'live' ? 'live' : 'mock';

const server = http.createServer((request, response) => {
  if (request.url === '/health') {
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    response.end(
      JSON.stringify({
        ok: true,
        service: 'calm-layer',
        mode: MODE,
        markets: MARKETS,
        timestamp: new Date().toISOString(),
      }),
    );
    return;
  }

  response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  response.end('Calm Layer public market relay');
});

const wss = new WebSocketServer({ server });

function broadcast(event: NormalizedMarketEvent): void {
  const payload = JSON.stringify(event);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

const mockFeed = new MockFeed(MARKETS, broadcast);
const upbitClient = new UpbitPublicClient(MARKETS, broadcast);

wss.on('connection', (client) => {
  client.send(
    JSON.stringify({
      type: 'market_state',
      market: 'ALL',
      timestamp: Date.now(),
      source: MODE === 'live' ? 'upbit' : 'mock',
      mode: MODE,
      connected: true,
      markets: MARKETS,
      scenario: MODE === 'mock' ? 'calm' : undefined,
    }),
  );

  client.on('message', (raw) => {
    const message = parseClientMessage(raw);
    if (!message) {
      return;
    }
    if (message.type === 'set_scenario') {
      if (MODE === 'mock') {
        mockFeed.playScenario(message.scenario, message.market ?? MARKETS[0], message.speed);
      } else {
        broadcast({
          type: 'market_state',
          market: 'ALL',
          timestamp: Date.now(),
          source: 'upbit',
          mode: 'live',
          connected: true,
          markets: MARKETS,
          warning: 'Replay controls are available in mock mode.',
        });
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`Calm Layer backend listening on http://localhost:${PORT}`);
  console.log(`Local WebSocket relay available at ws://localhost:${PORT}`);
  console.log(`Mode: ${MODE}. Markets: ${MARKETS.join(', ')}`);
});

if (MODE === 'live') {
  upbitClient.start();
} else {
  mockFeed.start();
}

function parseClientMessage(raw: WebSocket.RawData):
  | {
      type: 'set_scenario';
      scenario: Scenario;
      market?: string;
      speed?: ReplaySpeed;
    }
  | null {
  try {
    const payload = JSON.parse(Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw)) as {
      type?: unknown;
      scenario?: unknown;
      market?: unknown;
      speed?: unknown;
    };
    if (
      payload.type === 'set_scenario' &&
      (payload.scenario === 'calm' ||
        payload.scenario === 'panic' ||
        payload.scenario === 'toxic' ||
        payload.scenario === 'fomo')
    ) {
      return {
        type: 'set_scenario',
        scenario: payload.scenario,
        market: typeof payload.market === 'string' ? payload.market : undefined,
        speed:
          payload.speed === 'fast' || payload.speed === 'demo' || payload.speed === 'slow'
            ? payload.speed
            : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}
