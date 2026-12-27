import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import TeamManagement from './TeamManagement';
import * as adminApi from '../../api/adminApi';

jest.mock('../../api/adminApi', () => ({
  getAllTeams: jest.fn(),
  updateTeamReportGeneration: jest.fn()
}));

beforeEach(() => {
  jest.clearAllMocks();
  adminApi.getAllTeams.mockResolvedValue({ teams: [{ id: '1', name: 'Southampton', slug: 'southampton' }] });
});

test('saves the team switch and shows the saved state', async () => {
  adminApi.updateTeamReportGeneration.mockResolvedValue({ report_generation_enabled: true, report_generation_started_at: '2026-10-20T15:00:00Z' });
  render(<TeamManagement />);
  const toggle = await screen.findByRole('checkbox', { name: 'Generate match reports for Southampton' });
  expect(toggle).not.toBeChecked();
  fireEvent.click(toggle);
  await waitFor(() => expect(toggle).toBeChecked());
  expect(adminApi.updateTeamReportGeneration).toHaveBeenCalledWith('1', true);
});

test('keeps the previous state and displays an error if saving fails', async () => {
  adminApi.updateTeamReportGeneration.mockRejectedValue(new Error('Network error'));
  render(<TeamManagement />);
  const toggle = await screen.findByRole('checkbox', { name: 'Generate match reports for Southampton' });
  fireEvent.click(toggle);
  expect(await screen.findByText(/Failed to update match report generation: Network error/)).toBeInTheDocument();
  expect(toggle).not.toBeChecked();
});
