import React, { useState } from "react";
import StandingsModal from "../StandingsModal/StandingsModal";
import StandingsPositionCard from "../StandingsPositionCard/StandingsPositionCard";

export default function MatchLiveStandings({ standings, loading, match, teamSlug }) {
  const [open, setOpen] = useState(false);
  if (loading) return <p>Loading standings...</p>;
  if (!standings?.length) return <p>League table not available for this match</p>;

  const home = match?.teams?.home;
  const away = match?.teams?.away;
  const team = away?.team_slug === teamSlug ? away : home;
  const primaryStanding = standings.find((standing) => !standing.is_cup) || standings[0];
  const hasTeam = team?.team_id != null && primaryStanding?.table?.some(
    (entry) => String(entry.participant_id) === String(team.team_id),
  );

  return (
    <>
      {hasTeam ? (
        <StandingsPositionCard
          standings={standings}
          teamId={team.team_id}
          teamName={team.team_name}
          teamImage={team.team_image}
        />
      ) : <p>A table preview is not available for this team.</p>}
      <button type="button" className="match-live-view-all" onClick={() => setOpen(true)}>View full table</button>
      <StandingsModal isOpen={open} onClose={() => setOpen(false)} standings={standings} currentTeamId={team?.team_id} />
    </>
  );
}
