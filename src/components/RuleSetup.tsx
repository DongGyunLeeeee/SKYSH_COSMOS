import { ArrowLeft, Check, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import type { CalmRules } from '../types';

type RuleSetupProps = {
  initialRules: CalmRules;
  onSave: (rules: CalmRules) => void;
  onBack?: () => void;
};

export default function RuleSetup({ initialRules, onSave, onBack }: RuleSetupProps) {
  const [maxExposureKrw, setMaxExposureKrw] = useState(initialRules.maxExposureKrw);
  const [holdingPeriod, setHoldingPeriod] = useState<CalmRules['holdingPeriod']>(
    initialRules.holdingPeriod,
  );
  const [mode, setMode] = useState<CalmRules['mode']>(initialRules.mode);
  const [waitSecondsAfterShock, setWaitSecondsAfterShock] = useState<
    CalmRules['waitSecondsAfterShock']
  >(initialRules.waitSecondsAfterShock);
  const [hardStopEnabled, setHardStopEnabled] = useState(initialRules.hardStopEnabled);
  const [chaseGuardEnabled, setChaseGuardEnabled] = useState(initialRules.chaseGuardEnabled);

  const submit = () => {
    const requiredRecoveryGates = mode === 'strict' ? 3 : 2;
    onSave({
      maxExposureKrw: Math.max(0, Math.round(maxExposureKrw)),
      holdingPeriod,
      mode,
      requiredRecoveryGates,
      waitSecondsAfterShock,
      hardStopEnabled,
      chaseGuardEnabled,
      createdAt: initialRules.createdAt || new Date().toISOString(),
    });
  };

  return (
    <main className="setup-screen">
      <section className="setup-panel">
        <div className="setup-header">
          {onBack ? (
            <button className="icon-button" onClick={onBack} type="button" aria-label="돌아가기">
              <ArrowLeft size={18} />
            </button>
          ) : null}
          <div>
            <p className="eyebrow">Calm Layer</p>
            <h1>Calm Contract 설정</h1>
          </div>
        </div>

        <div className="question-stack">
          <label className="field">
            <span>내가 한 번에 감당 가능한 개인 노출 한도는 얼마인가요?</span>
            <div className="money-input">
              <input
                min={0}
                onChange={(event) => setMaxExposureKrw(Number(event.target.value))}
                type="number"
                value={maxExposureKrw}
              />
              <span>KRW</span>
            </div>
          </label>

          <div className="field">
            <span>기록을 돌아볼 때 기준으로 삼을 기간은 어느 쪽인가요?</span>
            <div className="segmented">
              {[
                ['intraday', '당일'],
                ['2-3d', '2~3일'],
                ['week+', '1주 이상'],
              ].map(([value, label]) => (
                <button
                  className={holdingPeriod === value ? 'segment active' : 'segment'}
                  key={value}
                  onClick={() => setHoldingPeriod(value as CalmRules['holdingPeriod'])}
                  type="button"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span>큰 변동 이후 최소 얼마 동안 기다릴까요?</span>
            <div className="segmented">
              {[
                [30, '30초'],
                [90, '90초'],
                [180, '180초'],
              ].map(([value, label]) => (
                <button
                  className={waitSecondsAfterShock === value ? 'segment active' : 'segment'}
                  key={value}
                  onClick={() =>
                    setWaitSecondsAfterShock(value as CalmRules['waitSecondsAfterShock'])
                  }
                  type="button"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span>회복 증거를 몇 개 확인해야 검토 가능 상태로 볼까요?</span>
            <div className="choice-grid">
              <button
                className={mode === 'strict' ? 'choice active' : 'choice'}
                onClick={() => setMode('strict')}
                type="button"
              >
                <strong>엄격 계약</strong>
                <span>회복 증거 4개 중 3개 필요</span>
              </button>
              <button
                className={mode === 'standard' ? 'choice active' : 'choice'}
                onClick={() => setMode('standard')}
                type="button"
              >
                <strong>표준 계약</strong>
                <span>회복 증거 4개 중 2개 필요</span>
              </button>
            </div>
          </div>

          <label className="switch-row">
            <span>위험 증거가 2개 이상이면 손대지 않기 규칙을 켤까요?</span>
            <input
              checked={hardStopEnabled}
              onChange={(event) => setHardStopEnabled(event.target.checked)}
              type="checkbox"
            />
          </label>

          <label className="switch-row">
            <span>급등 추격 주의 장치를 켤까요?</span>
            <input
              checked={chaseGuardEnabled}
              onChange={(event) => setChaseGuardEnabled(event.target.checked)}
              type="checkbox"
            />
          </label>
        </div>

        <button className="primary-button" onClick={submit} type="button">
          <ShieldCheck size={18} />
          <span>규칙 저장</span>
          <Check size={18} />
        </button>
        <p className="required-copy">
          이 앱은 매수·매도를 권유하지 않습니다. 실제 거래는 업비트에서 직접 결정하세요.
        </p>
      </section>
    </main>
  );
}
