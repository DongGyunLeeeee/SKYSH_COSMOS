import {
  Activity,
  Flame,
  PauseCircle,
  Radio,
  ShieldAlert,
  Waves,
} from 'lucide-react';
import EventCard from './EventCard';
import MarketCard from './MarketCard';
import type {
  CalmAssessment,
  CalmRules,
  OrderbookUpdate,
  ReplaySpeed,
  Scenario,
  TickerUpdate,
  TradeUpdate,
  UserEventAction,
} from '../types';

type MarketRollupView = {
  latestTicker?: TickerUpdate;
  latestTrades: TradeUpdate[];
  latestOrderbook?: OrderbookUpdate;
};

type CalmTerminalProps = {
  assessments: CalmAssessment[];
  connected: boolean;
  marketData: Record<string, MarketRollupView>;
  markets: string[];
  mode: 'mock' | 'live';
  onRecordAction: (action: UserEventAction, assessment: CalmAssessment) => void;
  onReplay: (scenario: Scenario) => void;
  onReplaySpeedChange: (speed: ReplaySpeed) => void;
  onSelectMarket: (market: string) => void;
  replaySpeed: ReplaySpeed;
  rules: CalmRules;
  selectedAssessment?: CalmAssessment;
  selectedMarket: string;
  scenario: Scenario;
  warning?: string;
};

export default function CalmTerminal({
  assessments,
  connected,
  marketData,
  markets,
  mode,
  onRecordAction,
  onReplay,
  onReplaySpeedChange,
  onSelectMarket,
  replaySpeed,
  rules,
  selectedAssessment,
  selectedMarket,
  scenario,
  warning,
}: CalmTerminalProps) {
  const selectedData = marketData[selectedMarket];
  const assessment = selectedAssessment ?? assessments[0];

  return (
    <main className="terminal">
      <section className="statement-band">
        <p>우리는 사용자가 더 빨리 거래하게 만들지 않습니다. 거래하기 전, 시장을 더 차분하게 보게 만듭니다.</p>
        <span>
          {connected ? '로컬 데이터 연결됨' : '로컬 데이터 연결 대기'} · {mode === 'mock' ? 'Mock' : 'Live'}
        </span>
      </section>

      {warning ? <div className="warning-line">{warning}</div> : null}

      <section className="control-row" aria-label="데모 컨트롤">
        <button
          className={scenario === 'calm' ? 'replay-button active' : 'replay-button'}
          onClick={() => onReplay('calm')}
          type="button"
        >
          <Waves size={17} />
          평온한 시장
        </button>
        <button
          className={scenario === 'panic' ? 'replay-button active' : 'replay-button'}
          onClick={() => onReplay('panic')}
          type="button"
        >
          <ShieldAlert size={17} />
          패닉성 급락 재생
        </button>
        <button
          className={scenario === 'toxic' ? 'replay-button active' : 'replay-button'}
          onClick={() => onReplay('toxic')}
          type="button"
        >
          <PauseCircle size={17} />
          위험한 하락 재생
        </button>
        <button
          className={scenario === 'fomo' ? 'replay-button active' : 'replay-button'}
          onClick={() => onReplay('fomo')}
          type="button"
        >
          <Flame size={17} />
          급등 추격 상황 재생
        </button>
        <div className="speed-control" aria-label="재생 속도">
          <span>재생 속도</span>
          {[
            ['fast', '빠르게'],
            ['demo', '시연용'],
            ['slow', '천천히'],
          ].map(([value, label]) => (
            <button
              className={replaySpeed === value ? 'speed-button active' : 'speed-button'}
              key={value}
              onClick={() => onReplaySpeedChange(value as ReplaySpeed)}
              type="button"
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="market-strip">
        {markets.map((market) => {
          const item = assessments.find((entry) => entry.market === market);
          return item ? (
            <MarketCard
              active={market === selectedMarket}
              assessment={item}
              key={market}
              onSelect={onSelectMarket}
            />
          ) : null;
        })}
      </section>

      <section className="split-demo">
        <RawMarketView data={selectedData} market={selectedMarket} />
        <CalmModeView
          assessment={assessment}
          maxExposureKrw={rules.maxExposureKrw}
          onRecordAction={onRecordAction}
        />
      </section>
    </main>
  );
}

function RawMarketView({ data, market }: { data?: MarketRollupView; market: string }) {
  const ticker = data?.latestTicker;
  const orderbook = data?.latestOrderbook;
  const price = ticker?.price
    ? new Intl.NumberFormat('ko-KR').format(Math.round(ticker.price))
    : '-';
  const move = ticker?.signedChangeRate ? ticker.signedChangeRate * 100 : 0;
  const moveClass = move >= 0 ? 'hot-up' : 'hot-down';

  return (
    <section className="raw-pane">
      <div className="pane-heading">
        <div>
          <p className="eyebrow">Raw Market View</p>
          <h2>일반 거래 화면</h2>
        </div>
        <Activity size={20} />
      </div>
      <div className="raw-price-row">
        <span>{market}</span>
        <strong>{price}</strong>
        <b className={moveClass}>{move.toFixed(2)}%</b>
      </div>
      <div className="raw-grid">
        <div>
          <h3>체결 피드</h3>
          <div className="trade-feed">
            {(data?.latestTrades ?? []).slice(0, 10).map((trade, index) => (
              <div className={trade.askBid === 'BID' ? 'feed-row hot-up' : 'feed-row hot-down'} key={`${trade.timestamp}-${index}`}>
                <span>{trade.askBid}</span>
                <strong>{Math.round(trade.tradePrice).toLocaleString('ko-KR')}</strong>
                <em>{trade.tradeVolume.toFixed(4)}</em>
              </div>
            ))}
          </div>
        </div>
        <div>
          <h3>호가 흐름</h3>
          <div className="depth-list">
            {(orderbook?.units ?? []).slice(0, 8).map((unit, index) => (
              <div className="depth-row" key={`${unit.askPrice}-${index}`}>
                <i style={{ width: `${Math.min(100, unit.askSize * unit.askPrice / 3_000_000)}%` }} />
                <span>{Math.round(unit.askPrice).toLocaleString('ko-KR')}</span>
                <strong>{Math.round(unit.bidPrice).toLocaleString('ko-KR')}</strong>
                <i style={{ width: `${Math.min(100, unit.bidSize * unit.bidPrice / 3_000_000)}%` }} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function CalmModeView({
  assessment,
  maxExposureKrw,
  onRecordAction,
}: {
  assessment?: CalmAssessment;
  maxExposureKrw: number;
  onRecordAction: (action: UserEventAction, assessment: CalmAssessment) => void;
}) {
  if (!assessment) {
    return (
      <section className="calm-pane">
        <div className="pane-heading">
          <div>
            <p className="eyebrow">Calm Mode View</p>
            <h2>Calm Mode</h2>
          </div>
          <Radio size={20} />
        </div>
        <p className="quiet-empty">데이터를 기다리고 있습니다.</p>
      </section>
    );
  }

  return (
    <section className="calm-pane">
      <div className="pane-heading">
        <div>
          <p className="eyebrow">Calm Mode View</p>
          <h2>Calm Mode</h2>
        </div>
        <Radio size={20} />
      </div>

      <div className="calm-summary">
        <div>
          <span>현재 상태</span>
          <strong>{assessment.statusLabel}</strong>
        </div>
        <div>
          <span>사전 노출 한도</span>
          <strong>{maxExposureKrw.toLocaleString('ko-KR')} KRW</strong>
        </div>
      </div>

      <div className="calm-state-list">
        {assessment.calmStates.map((state) => (
          <span key={state}>{state}</span>
        ))}
      </div>

      <EventCard assessment={assessment} onRecordAction={onRecordAction} />
    </section>
  );
}
