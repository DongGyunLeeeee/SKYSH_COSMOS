import { Activity, Circle, PauseCircle, ShieldAlert, ShieldCheck, TrendingUp } from 'lucide-react';
import type { CalmAssessment } from '../types';

type MarketCardProps = {
  assessment: CalmAssessment;
  active: boolean;
  onSelect: (market: string) => void;
};

export default function MarketCard({ assessment, active, onSelect }: MarketCardProps) {
  const Icon = getStatusIcon(assessment.statusLabel);
  const price = assessment.latestPrice
    ? new Intl.NumberFormat('ko-KR').format(Math.round(assessment.latestPrice))
    : '-';

  return (
    <button
      className={active ? 'market-card active' : 'market-card'}
      onClick={() => onSelect(assessment.market)}
      type="button"
    >
      <div className="market-card-top">
        <strong>{assessment.market}</strong>
        <span className={`status-pill ${assessment.classification.kind}`}>
          <Icon size={14} />
          {assessment.statusLabel}
        </span>
      </div>
      <div className="market-price">{price} KRW</div>
      <div className="state-tags">
        {assessment.calmStates.slice(0, 3).map((state) => (
          <span key={state}>{state}</span>
        ))}
      </div>
    </button>
  );
}

function getStatusIcon(status: CalmAssessment['statusLabel']) {
  if (status === '안정') {
    return ShieldCheck;
  }
  if (status === '급등 추격 주의') {
    return TrendingUp;
  }
  if (status === '손대지 않기 규칙 발동') {
    return ShieldAlert;
  }
  if (status === '판단 보류') {
    return PauseCircle;
  }
  if (status === '변동성 증가') {
    return Activity;
  }
  return Circle;
}
