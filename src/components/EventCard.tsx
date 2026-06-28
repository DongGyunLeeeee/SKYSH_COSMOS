import { CheckCircle2, Circle, Eye, ExternalLink, PauseCircle } from 'lucide-react';
import type { CalmAssessment, CalmChecklistItem, UserEventAction } from '../types';

type EventCardProps = {
  assessment: CalmAssessment;
  onRecordAction: (action: UserEventAction, assessment: CalmAssessment) => void;
};

export default function EventCard({ assessment, onRecordAction }: EventCardProps) {
  const checklist = assessment.classification.checklist;
  const bigMovePassed = checklist.dropShock.passed || checklist.fomoSurge.passed;
  const bigMoveDetail = checklist.fomoSurge.passed
    ? checklist.fomoSurge.detail
    : checklist.dropShock.detail;

  return (
    <section className="event-card" aria-label="이벤트 상세">
      <div className="event-card-header">
        <div>
          <p className="eyebrow">Event Detail Card</p>
          <h2>{assessment.eventTitle}</h2>
        </div>
        <span className={`result-chip ${assessment.classification.kind}`}>
          {assessment.classification.label}
        </span>
      </div>

      <div className="explanation-lines">
        {assessment.classification.explanation.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>

      <p className="checklist-note">
        이 결과는 매수·매도 신호가 아니라, 차분할 때 정한 규칙과 현재 시장 상태가 얼마나 일치하는지 보여주는 체크리스트입니다.
      </p>

      <div className="contract-checklist" aria-label="Calm Contract 체크리스트">
        <ChecklistLine
          detail={bigMoveDetail}
          label="큰 변동 조건"
          passed={bigMovePassed}
        />
        <ChecklistItem item={checklist.sellImbalance} />

        <div className="checklist-group">
          <div className="checklist-group-title">
            <strong>회복 증거 4개</strong>
            <span>
              {checklist.recoveryGateCount}/4 · 계약 기준 {checklist.requiredRecoveryGates}개
            </span>
          </div>
          {checklist.recoveryGates.map((item) => (
            <ChecklistItem item={item} key={item.id} />
          ))}
        </div>

        <div className="checklist-group">
          <div className="checklist-group-title">
            <strong>위험 증거 4개</strong>
            <span>{checklist.dangerGateCount}/4 · 손대지 않기 기준 2개</span>
          </div>
          {checklist.dangerGates.map((item) => (
            <ChecklistItem item={item} key={item.id} />
          ))}
        </div>

        <div className="final-check">
          <span>최종 결과</span>
          <strong>{checklist.finalResult}</strong>
        </div>
      </div>

      <div className="rule-result">
        <span>대기 규칙</span>
        <strong>큰 변동 이후 최소 {checklist.waitSecondsAfterShock}초</strong>
      </div>

      <details className="debug-scores">
        <summary>보조 데이터</summary>
        <div className="debug-score-grid">
          <Score label="패닉 후보" value={assessment.classification.scores.panicScore} />
          <Score label="위험 후보" value={assessment.classification.scores.informedScore} />
          <Score label="회복" value={assessment.classification.scores.refillRatio * 100} />
          <Score label="되돌림" value={assessment.classification.scores.reversalRatio * 100} />
        </div>
      </details>

      <div className="rule-result">
        <span>규칙 결과</span>
        <strong>{assessment.classification.label}</strong>
      </div>

      <p className="required-copy">
        이 앱은 매수·매도를 권유하지 않습니다. 실제 거래는 업비트에서 직접 결정하세요.
      </p>

      <div className="event-actions">
        <button onClick={() => onRecordAction('watched', assessment)} type="button">
          <Eye size={17} />
          관망했어요
        </button>
        <button onClick={() => onRecordAction('checked_upbit', assessment)} type="button">
          <ExternalLink size={17} />
          업비트에서 직접 확인했어요
        </button>
        <button onClick={() => onRecordAction('followed_rule', assessment)} type="button">
          <CheckCircle2 size={17} />
          내 규칙을 지켰어요
        </button>
        <button onClick={() => onRecordAction('broke_rule', assessment)} type="button">
          <PauseCircle size={17} />
          내 규칙을 어겼어요
        </button>
      </div>
    </section>
  );
}

function ChecklistItem({ item }: { item: CalmChecklistItem }) {
  return <ChecklistLine detail={item.detail} label={item.label} passed={item.passed} />;
}

function ChecklistLine({
  detail,
  label,
  passed,
}: {
  detail: string;
  label: string;
  passed: boolean;
}) {
  const Icon = passed ? CheckCircle2 : Circle;
  return (
    <div className={passed ? 'checklist-line passed' : 'checklist-line'}>
      <Icon size={16} />
      <span>{label}</span>
      <em>{detail}</em>
    </div>
  );
}

function Score({ label, value }: { label: string; value: number }) {
  const normalized = Math.max(0, Math.min(100, value));
  return (
    <div className="score-item">
      <span>{label}</span>
      <strong>{Math.round(normalized)}</strong>
      <div className="score-track">
        <i style={{ width: `${normalized}%` }} />
      </div>
    </div>
  );
}
