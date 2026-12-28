import { Link } from 'react-router-dom';
import { toPublicTeamSlug } from '../utils/teamSlug';

export default function StandingsTeamName({ entry, className }) {
  const name = entry.team_name || `Team #${entry.participant_id}`;
  const slug = entry.team_slug && toPublicTeamSlug(entry.team_slug, entry.team_name);
  if (entry.supported !== true || !slug) return <span className={className}>{name}</span>;
  return <Link className={className} to={`/${slug}`}>{name}</Link>;
}
