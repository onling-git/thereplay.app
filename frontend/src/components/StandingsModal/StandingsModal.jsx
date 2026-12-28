// src/components/StandingsModal/StandingsModal.jsx
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import StandingsTeamName from '../StandingsTeamName';
import './StandingsModal.css';

const StandingsModal = ({ isOpen, onClose, standings, currentTeamId }) => {
  const closeRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!isOpen) return undefined;
    const previous = document.activeElement;
    closeRef.current?.focus();
    const handleKey = (event) => {
      if (event.key === 'Escape') onCloseRef.current();
      if (event.key === 'Tab') {
        const dialog = closeRef.current?.closest('[role="dialog"]');
        const focusable = dialog?.querySelectorAll('button, a[href], [tabindex="0"]');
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
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('keydown', handleKey);
      previous?.focus();
    };
  }, [isOpen]);
  if (!isOpen) return null;

  return createPortal(
    <div className="standings-modal-overlay" onClick={onClose}>
      <div className="standings-modal-content card" role="dialog" aria-modal="true" aria-labelledby="standings-modal-title" onClick={(e) => e.stopPropagation()}>
        <div className="standings-modal-header">
          <h2 id="standings-modal-title" className="accent-heading">Full League Standings</h2>
          <button ref={closeRef} type="button" className="modal-close-btn" onClick={onClose} aria-label="Close modal">
            <X size={24} />
          </button>
        </div>
        
        <div className="standings-modal-body">
          {standings.map((standing) => (
            <div key={standing._id} className="modal-standings-table-container">
              <h3 className="accent-heading">{standing.league_name} - {standing.season_name}</h3>
              <div className="modal-table-wrapper" tabIndex={0} role="region" aria-label={`${standing.league_name} standings`}>
                <table className="modal-standings-table">
                  <thead>
                    <tr>
                      <th>Pos</th>
                      <th>Team</th>
                      <th>P</th>
                      <th>W</th>
                      <th>D</th>
                      <th>L</th>
                      <th>GF</th>
                      <th>GA</th>
                      <th>GD</th>
                      <th>Pts</th>
                      <th>Form</th>
                    </tr>
                  </thead>
                  <tbody>
                    {standing.table && standing.table.map((entry) => (
                      <tr 
                        key={entry.participant_id}
                        className={Number(entry.participant_id) === Number(currentTeamId) ? 'current-team' : ''}
                      >
                        <td>{entry.position}</td>
                        <td className="team-name-cell">
                          {entry.team_image && (
                            <img 
                              src={entry.team_image} 
                              alt={entry.team_name} 
                              className="team-logo-small"
                            />
                          )}
                          <StandingsTeamName entry={entry} />
                        </td>
                        <td>{entry.played}</td>
                        <td>{entry.won}</td>
                        <td>{entry.drawn}</td>
                        <td>{entry.lost}</td>
                        <td>{entry.goals_for}</td>
                        <td>{entry.goals_against}</td>
                        <td>{entry.goal_difference > 0 ? '+' : ''}{entry.goal_difference}</td>
                        <td><strong>{entry.points}</strong></td>
                        <td className="form-cell">
                          {entry.form && entry.form.map((result, idx) => (
                            <span 
                              key={idx} 
                              className={`form-badge form-${result.toLowerCase()}`}
                            >
                              {result}
                            </span>
                          ))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default StandingsModal;
