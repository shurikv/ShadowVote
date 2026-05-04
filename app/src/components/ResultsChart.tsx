interface Props {
  options: string[];
  results: number[];
}

export function ResultsChart({ options, results }: Props) {
  const maxVotes = Math.max(...results, 1);
  const totalVotes = results.reduce((a, b) => a + b, 0);

  return (
    <div className="results-chart">
      <h4>Results ({totalVotes} total votes)</h4>
      {options.map((opt, i) => {
        const pct = maxVotes > 0 ? (results[i] / maxVotes) * 100 : 0;
        return (
          <div className="result-bar-row" key={i}>
            <span className="result-label" title={opt}>
              {opt}
            </span>
            <div className="result-bar-track">
              <div
                className="result-bar-fill"
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="result-count">{results[i]}</span>
          </div>
        );
      })}
    </div>
  );
}
