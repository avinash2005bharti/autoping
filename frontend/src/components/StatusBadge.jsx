export function MonitorStatusBadge({ status, enabled }) {
  if (!enabled || status === 'paused') {
    return (
      <span className="badge badge-neutral">
        <span className="badge-dot" />
        Paused
      </span>
    );
  }
  if (status === 'up') {
    return (
      <span className="badge badge-success">
        <span className="badge-dot" />
        Up
      </span>
    );
  }
  if (status === 'down') {
    return (
      <span className="badge badge-danger">
        <span className="badge-dot" />
        Down
      </span>
    );
  }
  return (
    <span className="badge badge-info">
      <span className="badge-dot" />
      Pending
    </span>
  );
}

export function PingResultBadge({ status }) {
  if (status === 'success') {
    return (
      <span className="badge badge-success">
        <span className="badge-dot" />
        Success
      </span>
    );
  }
  if (status === 'timeout') {
    return (
      <span className="badge badge-warning">
        <span className="badge-dot" />
        Timeout
      </span>
    );
  }
  return (
    <span className="badge badge-danger">
      <span className="badge-dot" />
      Failure
    </span>
  );
}
