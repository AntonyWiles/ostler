import React from 'react';

interface StatusBadgeProps {
  status: 'healthy' | 'warning' | 'error' | 'unknown';
  label?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, label }) => {
  let displayLabel = label;
  if (!displayLabel) {
    displayLabel = status.charAt(0).toUpperCase() + status.slice(1);
  }

  const badgeClass = `badge badge-${status}`;

  return (
    <span className={badgeClass}>
      {displayLabel}
    </span>
  );
};
