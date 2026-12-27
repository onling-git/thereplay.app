import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "../TeamSeasonStatistics/TeamSeasonStatistics.css";

const SUMMARY_STATS = [
  { label: "Possession", names: ["possession %", "ball possession %", "possession"] },
  { label: "Total shots", names: ["shots total", "total shots"] },
  { label: "Dangerous attacks", names: ["dangerous attacks"] },
  { label: "Big chances created", names: ["big chances created"] },
];

const normalize = (value) => String(value || "")
  .replace(/([a-z])([A-Z])/g, "$1 $2")
  .replace(/[_-]/g, " ")
  .replace(/\s+/g, " ")
  .trim()
  .toLowerCase();

function valueFor(stats, name) {
  if (!name) return "—";
  const stat = stats.find((item) => normalize(item.type) === normalize(name));
  return stat?.value == null || stat.value === "" ? "—" : stat.value;
}

function summaryValue(stats, names) {
  const stat = names.map((name) => stats.find((item) => normalize(item.type) === name)).find(Boolean);
  return valueFor(stats, stat?.type);
}

function formatValue(value, percentage) {
  if (value === "—") return value;
  return percentage && !String(value).includes("%") ? `${value}%` : value;
}

function MatchStatsModal({ statistics, homeName, awayName, onClose }) {
  const closeRef = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    closeRef.current?.focus();
    const handleKey = (event) => {
      if (event.key === "Escape") onClose();
      if (event.key === "Tab") {
        const dialog = closeRef.current?.closest('[role="dialog"]');
        const focusable = dialog?.querySelectorAll('button, [tabindex="0"]');
        if (!focusable?.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
      previous?.focus();
    };
  }, [onClose]);

  const home = statistics.home || [];
  const away = statistics.away || [];
  const names = [...new Set([...home, ...away].map((stat) => stat.type).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));

  return createPortal(
    <div className="team-stats-modal-overlay" onClick={onClose}>
      <div className="team-stats-modal card" role="dialog" aria-modal="true" aria-labelledby="match-stats-modal-title" onClick={(event) => event.stopPropagation()}>
        <header className="team-stats-modal-header">
          <div>
            <h2 id="match-stats-modal-title" className="accent-heading">All Match Statistics</h2>
            <p>{homeName} vs {awayName}</p>
          </div>
          <button ref={closeRef} className="team-stats-close" type="button" onClick={onClose} aria-label="Close statistics">×</button>
        </header>
        <div className="team-stats-modal-body match-stats-modal-body" tabIndex={0}>
          <div className="match-stats-comparison-header"><span>{homeName}</span><span>{awayName}</span></div>
          <div className="team-stats-list">
            {names.map((name) => (
              <div className="match-stats-comparison-row" key={name}>
                <strong>{formatValue(valueFor(home, name), normalize(name).includes("possession"))}</strong>
                <span>{name.replace(/([a-z])([A-Z])/g, "$1 $2")}</span>
                <strong>{formatValue(valueFor(away, name), normalize(name).includes("possession"))}</strong>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default function MatchLiveStats({ match }) {
  const [open, setOpen] = useState(false);
  const closeModal = useCallback(() => setOpen(false), []);
  const matchStatus = match?.match_status?.short_name || match?.match_status?.state || "";
  const isInplayOrFinished = ["1H", "2H", "HT", "ET", "BT", "P", "SUSP", "FT", "FINISHED", "ENDED"]
    .includes(matchStatus.toUpperCase());
  const statistics = match?.statistics;
  const home = statistics?.home || [];
  const away = statistics?.away || [];
  const homeName = match?.teams?.home?.team_name || "Home";
  const awayName = match?.teams?.away?.team_name || "Away";

  if (!isInplayOrFinished) return <p>Match statistics will be available during and after the match</p>;
  if (!home.length && !away.length) return <p>Statistics not yet available for this match</p>;

  return (
    <>
      <div className="match-stats-comparison-header"><span>{homeName}</span><span>{awayName}</span></div>
      <div className="team-season-stat-grid match-stats-summary">
        {SUMMARY_STATS.map(({ label, names }) => (
            <div className="team-season-stat" key={label}>
              <span className="team-season-stat-label">{label}</span>
              <span className="team-season-stat-value match-stats-summary-values">
                <span>{formatValue(summaryValue(home, names), label === "Possession")}</span>
                <span>{formatValue(summaryValue(away, names), label === "Possession")}</span>
              </span>
            </div>
        ))}
      </div>
      <button type="button" className="match-live-view-all" onClick={() => setOpen(true)}>View all statistics</button>
      {open && <MatchStatsModal statistics={statistics} homeName={homeName} awayName={awayName} onClose={closeModal} />}
    </>
  );
}
