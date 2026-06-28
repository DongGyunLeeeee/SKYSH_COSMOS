import { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Monitor, Settings2 } from 'lucide-react';
import CalmTerminal from './components/CalmTerminal';
import MirrorReport from './components/MirrorReport';
import RuleSetup from './components/RuleSetup';
import { assessCalmState, type OrderbookPoint, type PricePoint, type TradePoint } from './lib/calmEngine';
import { appendWindow } from './lib/rollingWindow';
import {
  clearEventLogs,
  getDefaultRules,
  loadEventLogs,
  loadRules,
  saveEventLog,
  saveRules,
} from './lib/storage';
import type {
  CalmAssessment,
  CalmEventLog,
  CalmRules,
  NormalizedMarketEvent,
  OrderbookUpdate,
  ReplaySpeed,
  Scenario,
  TickerUpdate,
  TradeUpdate,
  UserEventAction,
} from './types';

type Screen = 'terminal' | 'report' | 'rules';

type MarketRollup = {
  prices: PricePoint[];
  trades: TradePoint[];
  orderbooks: OrderbookPoint[];
  latestTicker?: TickerUpdate;
  latestTrades: TradeUpdate[];
  latestOrderbook?: OrderbookUpdate;
  scenario?: Scenario;
};

const DEFAULT_MARKETS = ['KRW-BTC', 'KRW-ETH', 'KRW-XRP', 'KRW-SOL'];
const WINDOW_MS = 10 * 60 * 1000;
const WS_URL = import.meta.env.VITE_WS_URL ?? 'ws://localhost:8787';

function emptyRollup(): MarketRollup {
  return {
    prices: [],
    trades: [],
    orderbooks: [],
    latestTrades: [],
  };
}

export default function App() {
  const [rules, setRules] = useState<CalmRules | null>(() => loadRules());
  const [screen, setScreen] = useState<Screen>(() => (loadRules() ? 'terminal' : 'rules'));
  const [markets, setMarkets] = useState<string[]>(DEFAULT_MARKETS);
  const [selectedMarket, setSelectedMarket] = useState(DEFAULT_MARKETS[0]);
  const [marketData, setMarketData] = useState<Record<string, MarketRollup>>({});
  const [logs, setLogs] = useState<CalmEventLog[]>(() => loadEventLogs());
  const [connected, setConnected] = useState(false);
  const [mode, setMode] = useState<'mock' | 'live'>('mock');
  const [warning, setWarning] = useState<string | undefined>();
  const [activeScenario, setActiveScenario] = useState<Scenario>('calm');
  const [replaySpeed, setReplaySpeed] = useState<ReplaySpeed>('demo');
  const socketRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let reconnectTimer: number | undefined;
    let closedByEffect = false;

    const connect = () => {
      const socket = new WebSocket(WS_URL);
      socketRef.current = socket;

      socket.onopen = () => {
        setConnected(true);
        setWarning(undefined);
      };

      socket.onclose = () => {
        setConnected(false);
        if (!closedByEffect) {
          reconnectTimer = window.setTimeout(connect, 1500);
        }
      };

      socket.onerror = () => {
        setWarning('로컬 데이터 연결을 다시 확인 중입니다.');
      };

      socket.onmessage = (message) => {
        try {
          const event = JSON.parse(message.data) as NormalizedMarketEvent;
          applyMarketEvent(event);
        } catch {
          setWarning('일부 데이터 형식을 읽지 못했습니다.');
        }
      };
    };

    connect();

    return () => {
      closedByEffect = true;
      if (reconnectTimer) {
        window.clearTimeout(reconnectTimer);
      }
      socketRef.current?.close();
    };
  }, []);

  const applyMarketEvent = (event: NormalizedMarketEvent) => {
    if (event.type === 'market_state') {
      setMode(event.mode);
      setConnected(event.connected);
      setMarkets(event.markets.length ? event.markets : DEFAULT_MARKETS);
      setSelectedMarket((current) =>
        event.markets.includes(current) ? current : event.markets[0] ?? DEFAULT_MARKETS[0],
      );
      setWarning(event.warning);
      if (event.scenario) {
        setActiveScenario(event.scenario);
      }
      return;
    }

    setMarketData((previous) => {
      const current = previous[event.market] ?? emptyRollup();
      if (event.type === 'ticker') {
        return {
          ...previous,
          [event.market]: {
            ...current,
            latestTicker: event,
            scenario: event.scenario ?? current.scenario,
            prices: appendWindow(
              current.prices,
              {
                timestamp: event.timestamp,
                price: event.price,
                signedChangeRate: event.signedChangeRate,
              },
              WINDOW_MS,
            ),
          },
        };
      }

      if (event.type === 'trade') {
        return {
          ...previous,
          [event.market]: {
            ...current,
            scenario: event.scenario ?? current.scenario,
            trades: appendWindow(
              current.trades,
              {
                timestamp: event.timestamp,
                tradePrice: event.tradePrice,
                tradeVolume: event.tradeVolume,
                askBid: event.askBid,
              },
              WINDOW_MS,
              2000,
            ),
            latestTrades: [event, ...current.latestTrades].slice(0, 16),
          },
        };
      }

      return {
        ...previous,
        [event.market]: {
          ...current,
          latestOrderbook: event,
          scenario: event.scenario ?? current.scenario,
          orderbooks: appendWindow(
            current.orderbooks,
            {
              timestamp: event.timestamp,
              units: event.units,
            },
            WINDOW_MS,
          ),
        },
      };
    });
  };

  const activeRules = rules ?? getDefaultRules();

  const assessments = useMemo(() => {
    const histories = Object.fromEntries(
      markets.map((market) => [market, marketData[market]?.prices ?? []]),
    );
    const btcPrices = marketData['KRW-BTC']?.prices ?? [];
    return markets.map((market) =>
      assessCalmState(
        {
          market,
          trades: marketData[market]?.trades ?? [],
          orderbooks: marketData[market]?.orderbooks ?? [],
          prices: marketData[market]?.prices ?? [],
          btcPrices,
          marketPriceHistories: histories,
          scenario: marketData[market]?.scenario,
        },
        activeRules,
      ),
    );
  }, [activeRules, marketData, markets]);

  const selectedAssessment =
    assessments.find((assessment) => assessment.market === selectedMarket) ?? assessments[0];

  useEffect(() => {
    const actionable = assessments.filter(
      (assessment) =>
        assessment.classification.kind !== 'unknown' && assessment.eventCategory !== 'calm',
    );

    actionable.forEach((assessment) => {
      const eventKey = buildEventKey(assessment);
      const next = saveEventLog({
        id: `${eventKey}:seen`,
        eventKey,
        market: assessment.market,
        label: assessment.classification.label,
        classificationKind: assessment.classification.kind,
        category: assessment.eventCategory,
        action: 'seen',
        scenario: assessment.scenario,
        createdAt: new Date().toISOString(),
      });
      setLogs(next);
    });
  }, [assessments]);

  const handleSaveRules = (nextRules: CalmRules) => {
    saveRules(nextRules);
    setRules(nextRules);
    setScreen('terminal');
  };

  const handleReplay = (scenario: Scenario) => {
    setActiveScenario(scenario);
    setMarketData((previous) => ({
      ...previous,
      [selectedMarket]: emptyRollup(),
    }));
    socketRef.current?.send(
      JSON.stringify({
        type: 'set_scenario',
        scenario,
        market: selectedMarket,
        speed: replaySpeed,
      }),
    );
  };

  const handleRecordAction = (action: UserEventAction, assessment: CalmAssessment) => {
    const eventKey = buildEventKey(assessment);
    const next = saveEventLog({
      id: `${eventKey}:${action}:${Date.now()}`,
      eventKey,
      market: assessment.market,
      label: assessment.classification.label,
      classificationKind: assessment.classification.kind,
      category: assessment.eventCategory,
      action,
      scenario: assessment.scenario,
      createdAt: new Date().toISOString(),
    });
    setLogs(next);
  };

  const handleClearLogs = () => {
    clearEventLogs();
    setLogs([]);
  };

  if (!rules || screen === 'rules') {
    return (
      <RuleSetup
        initialRules={rules ?? getDefaultRules()}
        onSave={handleSaveRules}
        onBack={rules ? () => setScreen('terminal') : undefined}
      />
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Calm Layer</p>
          <h1>시장을 차분하게 보는 레이어</h1>
        </div>
        <nav className="topnav" aria-label="주요 화면">
          <button
            className={screen === 'terminal' ? 'nav-button active' : 'nav-button'}
            onClick={() => setScreen('terminal')}
            type="button"
          >
            <Monitor size={17} />
            터미널
          </button>
          <button
            className={screen === 'report' ? 'nav-button active' : 'nav-button'}
            onClick={() => setScreen('report')}
            type="button"
          >
            <BarChart3 size={17} />
            미러 리포트
          </button>
          <button className="nav-button" onClick={() => setScreen('rules')} type="button">
            <Settings2 size={17} />
            규칙
          </button>
        </nav>
      </header>

      {screen === 'terminal' ? (
        <CalmTerminal
          assessments={assessments}
          connected={connected}
          marketData={marketData}
          markets={markets}
          mode={mode}
          onRecordAction={handleRecordAction}
          onReplay={handleReplay}
          onReplaySpeedChange={setReplaySpeed}
          onSelectMarket={setSelectedMarket}
          replaySpeed={replaySpeed}
          rules={rules}
          selectedAssessment={selectedAssessment}
          selectedMarket={selectedMarket}
          scenario={activeScenario}
          warning={warning}
        />
      ) : (
        <MirrorReport logs={logs} onClear={handleClearLogs} />
      )}
    </div>
  );
}

function buildEventKey(assessment: CalmAssessment): string {
  const bucket = Math.floor(assessment.asOf / (5 * 60 * 1000));
  return `${assessment.market}:${assessment.classification.kind}:${assessment.eventCategory}:${bucket}`;
}
