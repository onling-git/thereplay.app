import { Navigate, useParams } from 'react-router-dom';
import { getMatchUrl } from '../utils/matchUrl.mjs';

export default function BareMatchRedirect() {
  const { teamSlug, matchId } = useParams();
  return <Navigate to={getMatchUrl(matchId, teamSlug)} replace />;
}
