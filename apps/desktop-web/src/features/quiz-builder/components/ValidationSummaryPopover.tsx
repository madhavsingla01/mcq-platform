import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, X } from 'lucide-react';
import type { BuilderValidationReport, ValidationIssue } from '../types';

export interface ValidationSummaryPopoverProps {
  report: BuilderValidationReport;
  onJumpToQuestion: (questionId: string) => void;
  onOpenConfiguration: () => void;
  onClose: () => void;
}

export const ValidationSummaryPopover: React.FC<ValidationSummaryPopoverProps> = ({
  report,
  onJumpToQuestion,
  onOpenConfiguration,
  onClose,
}) => {
  const handleSelectIssue = (issue: ValidationIssue) => {
    if (issue.questionId) {
      onJumpToQuestion(issue.questionId);
    } else {
      onOpenConfiguration();
    }
    onClose();
  };

  return (
    <div
      className="uqb-validation-popover"
      role="dialog"
      aria-label="Validation check details"
    >
      <div className="uqb-validation-popover-header">
        <div>
          <strong>Validation Engine</strong>
          <span>{report.readinessScore}% ready · {report.errors.length} blocking</span>
        </div>
        <button
          type="button"
          className="uqb-icon-btn"
          onClick={onClose}
          aria-label="Close validation checklist"
        >
          <X size={15} />
        </button>
      </div>

      <div className="uqb-validation-popover-list">
        {report.errors.length === 0 && report.warnings.length === 0 ? (
          <div className="uqb-validation-pass">
            <CheckCircle2 size={18} aria-hidden="true" />
            <div>
              <strong>All integrity checks passed</strong>
              <p>Content, answer keys, media accessibility, and quiz rules are valid.</p>
            </div>
          </div>
        ) : (
          <>
            {report.errors.map((issue) => (
              <button
                key={issue.id}
                type="button"
                className="uqb-validation-issue is-error"
                onClick={() => handleSelectIssue(issue)}
              >
                <AlertCircle size={15} aria-hidden="true" />
                <span>{issue.message}</span>
              </button>
            ))}
            {report.warnings.map((issue) => (
              <button
                key={issue.id}
                type="button"
                className="uqb-validation-issue is-warning"
                onClick={() => handleSelectIssue(issue)}
              >
                <AlertTriangle size={15} aria-hidden="true" />
                <span>{issue.message}</span>
              </button>
            ))}
          </>
        )}
      </div>
    </div>
  );
};

export default ValidationSummaryPopover;
