import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { TeamHubCommunitySection, TeamHubDiscussionView } from '../components/TeamHubCommunity';
import { getTeamCoverage } from '../api';
import { samePublicTeamSlug } from '../utils/teamSlug';
import { teamMetadata } from '../utils/pageMetadata.mjs';
import PageMetadata from '../components/PageMetadata';

const TeamCommunityDiscussion = () => {
  const { teamSlug, discussionId } = useParams();
  const [team, setTeam] = useState(null);
  useEffect(() => {
    let active = true;
    setTeam(null);
    getTeamCoverage().then(coverage => {
      if (!Array.isArray(coverage?.teams)) throw new Error('Invalid public team coverage response');
      const found = coverage.teams.find(item => samePublicTeamSlug(item.slug, teamSlug, item.name));
      if (!found?.name) throw new Error(`Team not found in public coverage: ${teamSlug}`);
      if (active) setTeam({ slug: teamSlug, name: found.name });
    }).catch(error => console.error('Error loading community metadata:', error));
    return () => { active = false; };
  }, [teamSlug]);
  const teamName = team?.slug === teamSlug ? team.name : null;
  const displayName = teamName || teamSlug.replace(/-/g, ' ').replace(/\b[a-z]/g, letter => letter.toUpperCase());

  if (!discussionId) {
    return (
      <div className="team-overview">
        {teamName && <PageMetadata key={`metadata:${teamSlug}`} metadata={teamMetadata(teamName, 'community')} />}
        <h1>{displayName} Community</h1>
        <Link to={`/${teamSlug}`} className="card-link">Back to team hub</Link>
        <TeamHubCommunitySection key={teamSlug} teamSlug={teamSlug} />
      </div>
    );
  }

  return <TeamHubDiscussionView key={`${teamSlug}:${discussionId}`} teamSlug={teamSlug} discussionId={discussionId} teamName={teamName} />;
};

export default TeamCommunityDiscussion;
