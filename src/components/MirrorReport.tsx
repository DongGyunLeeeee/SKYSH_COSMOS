import { RotateCcw } from 'lucide-react';
import type { CalmEventLog } from '../types';

type MirrorReportProps = {
  logs: CalmEventLog[];
  onClear: () => void;
};

export default function MirrorReport({ logs, onClear }: MirrorReportProps) {
  const seenEvents = uniqueByEvent(logs.filter((log) => log.action === 'seen'));
  const followed = logs.filter((log) => log.action === 'followed_rule').length;
  const broken = logs.filter((log) => log.action === 'broke_rule').length;
  const breakdown = {
    panic: seenEvents.filter((log) => log.category === 'panic_candidate').length,
    toxic: seenEvents.filter((log) => log.category === 'toxic_candidate').length,
    fomo: seenEvents.filter((log) => log.category === 'fomo_chase').length,
    unknown: seenEvents.filter((log) => log.category === 'unknown').length,
  };

  const insight = buildInsight(breakdown, broken, followed);

  return (
    <main className="report-screen">
      <section className="report-header">
        <div>
          <p className="eyebrow">Mirror Report</p>
          <h2>감정 패턴 기록</h2>
        </div>
        <button className="secondary-button" onClick={onClear} type="button">
          <RotateCcw size={17} />
          기록 초기화
        </button>
      </section>

      <section className="metric-grid">
        <Metric label="확인한 이벤트" value={seenEvents.length} />
        <Metric label="규칙을 지킨 횟수" value={followed} />
        <Metric label="규칙을 어긴 횟수" value={broken} />
      </section>

      <section className="breakdown">
        <h3>분류별 기록</h3>
        <div className="breakdown-row">
          <span>급락 패닉 후보</span>
          <strong>{breakdown.panic}</strong>
        </div>
        <div className="breakdown-row">
          <span>위험한 하락 후보</span>
          <strong>{breakdown.toxic}</strong>
        </div>
        <div className="breakdown-row">
          <span>급등 추격 후보</span>
          <strong>{breakdown.fomo}</strong>
        </div>
        <div className="breakdown-row">
          <span>판단 보류</span>
          <strong>{breakdown.unknown}</strong>
        </div>
      </section>

      <section className="insight-panel">
        <h3>차분한 메모</h3>
        <p>{insight}</p>
        <p>이 리포트는 투자 성과 평가가 아니라 감정 패턴 기록입니다.</p>
      </section>
    </main>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function uniqueByEvent(logs: CalmEventLog[]): CalmEventLog[] {
  const seen = new Set<string>();
  return logs.filter((log) => {
    if (seen.has(log.eventKey)) {
      return false;
    }
    seen.add(log.eventKey);
    return true;
  });
}

function buildInsight(
  breakdown: { panic: number; toxic: number; fomo: number; unknown: number },
  broken: number,
  followed: number,
): string {
  if (breakdown.fomo > 0 && broken > followed) {
    return '당신은 급등 추격 카드가 떴을 때 규칙을 어기는 경향이 있습니다.';
  }
  if (breakdown.toxic > 0 && followed >= broken) {
    return '위험한 하락 카드에서는 비교적 차분하게 관망했습니다.';
  }
  if (breakdown.panic > 0) {
    return '급락 패닉 후보에서는 먼저 정한 노출 한도를 다시 확인하는 흐름이 보입니다.';
  }
  return '아직 충분한 기록이 없습니다. 다음 이벤트에서 선택한 행동이 여기에 쌓입니다.';
}
