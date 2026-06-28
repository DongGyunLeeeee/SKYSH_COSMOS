# Calm Layer

Calm Layer is a hackathon MVP that adds a low-stimulation viewing layer over public Upbit market data. It does not execute orders, does not ask for API keys, and does not use private exchange APIs.

The product helps a user compare a stimulating raw market view with a calmer rule guard, then record how they responded to large market events in a Mirror Report.

## Calm Contract

The rule system is checklist-based and non-advisory. The main result is not a weighted score. It is a transparent contract check against current public market data.

`CalmRules` is stored in browser `localStorage`:

```ts
type CalmRules = {
  maxExposureKrw: number;
  holdingPeriod: "intraday" | "2-3d" | "week+";
  mode: "strict" | "standard";
  requiredRecoveryGates: 2 | 3;
  waitSecondsAfterShock: 30 | 90 | 180;
  hardStopEnabled: boolean;
  chaseGuardEnabled: boolean;
  createdAt: string;
};
```

Contract modes:

- `strict`: recovery evidence must pass 3 of 4 gates.
- `standard`: recovery evidence must pass 2 of 4 gates.

Gate-based result flow:

- Insufficient data: `판단 보류`
- FOMO surge with chase guard: `급등 추격 주의`
- No drop shock: `안정`
- Drop shock and danger gates >= 2: `차분할 때 정한 손대지 않기 규칙 발동`
- Drop shock, sell imbalance, and enough recovery gates: `사전 규칙 검토 가능 상태`
- Otherwise: `판단 보류`

Weighted scores are kept only as secondary debug data.

## Run

```bash
npm install
npm run dev
```

Frontend: `http://127.0.0.1:5173`  
Backend and local WebSocket relay: `http://localhost:8787` / `ws://localhost:8787`

Health check:

```bash
curl http://localhost:8787/health
```

## Scripts

```bash
npm run dev
npm run build
npm run test
```

## Mock and Live Modes

Mock mode is the default so the demo works without internet access or live market movement:

```bash
npm run dev
```

Live mode attempts to connect to Upbit public quotation WebSocket data only:

```bash
DATA_MODE=live npm run dev
```

Default markets are `KRW-BTC,KRW-ETH,KRW-XRP,KRW-SOL`. Override them with:

```bash
MARKETS=KRW-BTC,KRW-ETH npm run dev
```

The backend subscribes only to public `ticker`, `trade`, and `orderbook` streams at `wss://api.upbit.com/websocket/v1`.

## Why There Is No Order Execution

Calm Layer is not a trading app. It intentionally has no order form, no account connection, no Upbit API key input, and no private API usage. The user makes actual decisions directly in Upbit.

Required product disclaimer:

> 이 앱은 매수·매도를 권유하지 않습니다. 실제 거래는 업비트에서 직접 결정하세요.

## Demo Scenarios

The terminal includes replay controls:

- 평온한 시장
- 패닉성 급락 재생
- 위험한 하락 재생
- 급등 추격 상황 재생

Replay speed can be changed in the terminal:

- 빠르게: compressed demo check
- 시연용: default pace for recording
- 천천히: slow walkthrough for narration

Each replay feeds synthetic ticker, trade, and orderbook data through the same `src/lib/calmEngine.ts` functions used for live data.

## Core Files

- `server/index.ts`: HTTP health endpoint and local WebSocket relay
- `server/upbitClient.ts`: Upbit public WebSocket client with reconnect backoff
- `server/mockFeed.ts`: mock and replay market generator
- `src/lib/calmEngine.ts`: pure TypeScript classification engine
- `src/components/RuleSetup.tsx`: onboarding and local rules
- `src/components/CalmTerminal.tsx`: raw versus calm split view
- `src/components/MirrorReport.tsx`: localStorage-based behavior report
